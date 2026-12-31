// Tiny localhost-only HTTP server used by the control-pbe agent bridges.
// Requests are accepted on a background thread and handed to Unity's main
// thread through Pump(), because almost every Unity API is main-thread only.
//
// Only binds to 127.0.0.1. Only used by PbeAgentBridge (development builds and
// the editor) and PbeEditorBridge (editor only). Never compiled into gameplay logic.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace Pbe.Agent
{
    public sealed class PbeRequest
    {
        public string Method;
        public string Path;
        public Dictionary<string, string> Query = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        internal ManualResetEventSlim Done = new ManualResetEventSlim(false);
        internal int Status = 200;
        internal string Body = "{}";
        private int responded;

        public string Get(string key, string fallback = null)
        {
            return Query.TryGetValue(key, out var v) ? v : fallback;
        }

        public int GetInt(string key, int fallback)
        {
            return Query.TryGetValue(key, out var v) && int.TryParse(v, out var i) ? i : fallback;
        }

        public float GetFloat(string key, float fallback)
        {
            return Query.TryGetValue(key, out var v) &&
                   float.TryParse(v, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var f)
                ? f
                : fallback;
        }

        /// <summary>Send the response. Safe to call once; later calls are ignored.</summary>
        public void Respond(int status, string json)
        {
            if (Interlocked.Exchange(ref responded, 1) == 1) return;
            Status = status;
            Body = json ?? "{}";
            Done.Set();
        }

        public void Ok(object value) => Respond(200, PbeJson.Write(value));

        /// <summary>Errors always say what to do instead, so an agent can recover.</summary>
        public void Error(int status, string error, string hint)
        {
            Respond(status, PbeJson.Write(new Dictionary<string, object> { { "ok", false }, { "error", error }, { "hint", hint } }));
        }
    }

    public sealed class PbeHttpServer : IDisposable
    {
        private readonly ConcurrentQueue<PbeRequest> pending = new ConcurrentQueue<PbeRequest>();
        private readonly Action<PbeRequest> handler;
        private TcpListener listener;
        private Thread acceptThread;
        private volatile bool running;

        public int Port { get; private set; }

        /// <summary>How long a request waits for the main thread before timing out.</summary>
        public TimeSpan RequestTimeout = TimeSpan.FromMinutes(30);

        public PbeHttpServer(Action<PbeRequest> handler)
        {
            this.handler = handler;
        }

        /// <summary>Binds the first free port in [firstPort, lastPort]. Returns false if none is free.</summary>
        public bool Start(int firstPort, int lastPort)
        {
            for (int port = firstPort; port <= lastPort; port++)
            {
                try
                {
                    var l = new TcpListener(IPAddress.Loopback, port);
                    l.Start();
                    listener = l;
                    Port = port;
                    running = true;
                    acceptThread = new Thread(AcceptLoop) { IsBackground = true, Name = "pbe-agent-http" };
                    acceptThread.Start();
                    return true;
                }
                catch (SocketException)
                {
                    // Port in use (another editor, virtual player or build). Try the next one.
                }
            }
            return false;
        }

        /// <summary>Call from the main thread every frame (Update or EditorApplication.update).</summary>
        public void Pump(int maxPerFrame = 8)
        {
            for (int i = 0; i < maxPerFrame && pending.TryDequeue(out var req); i++)
            {
                try
                {
                    handler(req);
                }
                catch (Exception e)
                {
                    req.Error(500, e.GetType().Name + ": " + e.Message, "See the Unity console for the stack trace, then fix the bridge handler.");
                    UnityEngine.Debug.LogException(e);
                }
            }
        }

        private void AcceptLoop()
        {
            while (running)
            {
                TcpClient client;
                try
                {
                    client = listener.AcceptTcpClient();
                }
                catch
                {
                    break; // listener stopped
                }
                var t = new Thread(() => Serve(client)) { IsBackground = true, Name = "pbe-agent-conn" };
                t.Start();
            }
        }

        private void Serve(TcpClient client)
        {
            using (client)
            {
                try
                {
                    client.ReceiveTimeout = 10000;
                    var stream = client.GetStream();
                    var req = ReadRequest(stream);
                    if (req == null) return;

                    pending.Enqueue(req);
                    if (!req.Done.Wait(RequestTimeout))
                    {
                        req.Error(504, "timeout", "The main thread did not answer in time. Is the editor paused, compiling or showing a modal dialog?");
                    }
                    WriteResponse(stream, req.Status, req.Body);
                }
                catch
                {
                    // Client went away; nothing to do.
                }
            }
        }

        private static PbeRequest ReadRequest(NetworkStream stream)
        {
            // Read headers (bodies are not used: every argument travels in the query string).
            var buffer = new MemoryStream();
            var one = new byte[1];
            int matched = 0;
            byte[] end = { 13, 10, 13, 10 };
            while (buffer.Length < 16384)
            {
                int n = stream.Read(one, 0, 1);
                if (n <= 0) return null;
                buffer.WriteByte(one[0]);
                matched = one[0] == end[matched] ? matched + 1 : (one[0] == end[0] ? 1 : 0);
                if (matched == 4) break;
            }

            var head = Encoding.ASCII.GetString(buffer.ToArray());
            var firstLine = head.Split(new[] { "\r\n" }, StringSplitOptions.None)[0];
            var parts = firstLine.Split(' ');
            if (parts.Length < 2) return null;

            var req = new PbeRequest { Method = parts[0].ToUpperInvariant() };
            var target = parts[1];
            int q = target.IndexOf('?');
            req.Path = (q >= 0 ? target.Substring(0, q) : target).TrimEnd('/');
            if (req.Path == "") req.Path = "/";
            if (q >= 0)
            {
                foreach (var pair in target.Substring(q + 1).Split('&'))
                {
                    if (pair.Length == 0) continue;
                    int eq = pair.IndexOf('=');
                    var k = Uri.UnescapeDataString((eq >= 0 ? pair.Substring(0, eq) : pair).Replace('+', ' '));
                    var v = eq >= 0 ? Uri.UnescapeDataString(pair.Substring(eq + 1).Replace('+', ' ')) : "true";
                    req.Query[k] = v;
                }
            }
            return req;
        }

        private static void WriteResponse(NetworkStream stream, int status, string body)
        {
            var bytes = Encoding.UTF8.GetBytes(body);
            var header = "HTTP/1.1 " + status + " " + (status == 200 ? "OK" : "Error") + "\r\n" +
                         "Content-Type: application/json; charset=utf-8\r\n" +
                         "Content-Length: " + bytes.Length + "\r\n" +
                         "Connection: close\r\n\r\n";
            var h = Encoding.ASCII.GetBytes(header);
            stream.Write(h, 0, h.Length);
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush();
        }

        public void Dispose()
        {
            running = false;
            try { listener?.Stop(); } catch { }
            while (pending.TryDequeue(out var req))
            {
                req.Error(503, "shutting down", "The bridge stopped (play mode ended, domain reload or quit). Wait a moment and retry.");
            }
        }
    }
}
