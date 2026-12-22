// Icon beside the Windows clock: shows whether Primos is running, opens it and controls its service.
// Built by scripts/package.ts like PrimosService.cs (C# 5). Setup starts it at sign-in for every Windows user.
// It has no special access: state comes from the service list and /api/health, and changes ask for an administrator.
// Usage: PrimosTray.exe [service name] [replace]
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Primos")]
[assembly: AssemblyProduct("Primos")]

class PrimosTray : ApplicationContext
{
    static readonly string Folder = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    readonly string name;
    readonly NotifyIcon tray = new NotifyIcon();
    readonly ContextMenuStrip menu = new ContextMenuStrip();
    readonly ToolStripLabel state = new ToolStripLabel();
    readonly ToolStripMenuItem open, start, restart, stop;
    readonly Icon working, idle;
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 5000 };
    bool checking;
    string doing; // What the person asked for, while it runs.

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        string name = args.Length > 0 ? args[0] : "Primos";
        if (!Regex.IsMatch(name, @"^\w+$") || !Environment.UserInteractive) return 1;
        using (var single = new Mutex(false, @"Local\PrimosTray-" + name))
        {
            // One icon per signed-in user. After an update the new version waits for the old one to leave.
            bool mine;
            try { mine = single.WaitOne(args.Length > 1 && args[1] == "replace" ? 15000 : 0); }
            catch (AbandonedMutexException) { mine = true; }
            if (!mine) return 0;
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new PrimosTray(name));
            single.ReleaseMutex();
        }
        return 0;
    }

    PrimosTray(string name)
    {
        this.name = name;
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("primos.ico"))
            working = new Icon(stream, SystemInformation.SmallIconSize);
        idle = Gray(working);

        menu.ShowImageMargin = false;
        menu.Font = new Font(SystemFonts.MenuFont.FontFamily, 11);
        state.Margin = new Padding(0, 10, 0, 8);
        state.TextAlign = ContentAlignment.MiddleLeft;
        menu.Items.Add(state);
        open = Add("Abrir Primos", Open);
        open.Font = new Font(menu.Font, FontStyle.Bold);
        start = Add("Iniciar Primos", () => Control("start", "Iniciando…", null));
        restart = Add("Reiniciar Primos", () => Control("restart", "Reiniciando…", "Reiniciar o Primos?\n\nTodas as telas ficam sem conexão até ele voltar."));
        menu.Items.Add(new ToolStripSeparator());
        Add("Ocultar este ícone", ExitThread);
        menu.Items.Add(new ToolStripSeparator());
        stop = Add("Parar Primos", () => Control("stop", "Parando…", "Parar o Primos?\n\nNenhuma tela funciona até ele ser iniciado de novo."));
        var handle = menu.Handle; // Created now, so background checks can report to this thread.

        tray.ContextMenuStrip = menu;
        // A tap is a left click. Show the same menu, opened the way Windows opens it for a right click.
        var show = typeof(NotifyIcon).GetMethod("ShowContextMenu", BindingFlags.Instance | BindingFlags.NonPublic);
        tray.MouseUp += (sender, e) => { if (e.Button == MouseButtons.Left) show.Invoke(tray, null); };
        Show(new Seen { Text = "Verificando…" });
        tray.Visible = true;
        timer.Tick += (sender, e) => Check();
        timer.Start();
        Check();
    }

    ToolStripMenuItem Add(string text, Action action)
    {
        // About 48 pixels tall at 100%, for touch screens.
        int space = 13 * SystemInformation.SmallIconSize.Height / 16;
        var item = new ToolStripMenuItem(text) { Padding = new Padding(0, space, 0, space) };
        item.Click += (sender, e) => action();
        menu.Items.Add(item);
        return item;
    }

    protected override void ExitThreadCore()
    {
        timer.Stop();
        tray.Visible = false; // Otherwise the icon stays until the mouse passes over it.
        tray.Dispose();
        base.ExitThreadCore();
    }

    // ---- State ----

    class Seen
    {
        public string Text, Version, Newer;
        public bool Installed, Stopped, Busy;
    }

    void Check()
    {
        if (checking) return;
        checking = true;
        ThreadPool.QueueUserWorkItem(ignored =>
        {
            Seen seen;
            try { seen = Look(); }
            catch (Exception) { seen = new Seen { Text = "Estado desconhecido" }; }
            try { menu.BeginInvoke(new Action(() => { checking = false; Show(seen); })); }
            catch (InvalidOperationException) { } // Closing.
        });
    }

    Seen Look()
    {
        var service = Status(name);
        var seen = new Seen { Installed = service != null, Stopped = service == ServiceControllerStatus.Stopped, Version = Health(), Newer = NewerTray() };
        var updater = Status(name + "Updater");
        seen.Busy = updater != null && updater != ServiceControllerStatus.Stopped;
        seen.Text = seen.Busy ? "Atualizando…"
            : seen.Version != null ? "Funcionando"
            : service == null ? "Não instalado"
            : service == ServiceControllerStatus.Stopped ? "Parado"
            : service == ServiceControllerStatus.StopPending ? "Parando…"
            : service == ServiceControllerStatus.StartPending ? "Iniciando…" : "Aguardando resposta…";
        return seen;
    }

    void Show(Seen seen)
    {
        if (seen.Newer != null && doing == null)
        {
            try
            {
                Process.Start(new ProcessStartInfo(seen.Newer, name + " replace") { UseShellExecute = false });
                ExitThread();
                return;
            }
            catch (Win32Exception) { } // Still being copied or already removed. The next check tries again.
        }
        bool answers = seen.Version != null, free = seen.Installed && !seen.Busy && doing == null;
        SetState("Primos" + (answers ? " " + seen.Version : "") + " · " + (doing ?? seen.Text));
        tray.Icon = answers ? working : idle;
        open.Enabled = answers;
        start.Visible = seen.Stopped;
        restart.Visible = stop.Visible = !seen.Stopped;
        start.Enabled = restart.Enabled = stop.Enabled = free;
    }

    void SetState(string text)
    {
        state.Text = tray.Text = text;
        // The menu measures only its commands, which would cut a longer state.
        menu.MinimumSize = new Size(TextRenderer.MeasureText(text, menu.Font).Width + 32, 0);
    }

    static ServiceControllerStatus? Status(string service)
    {
        try { using (var found = new ServiceController(service)) return found.Status; }
        catch (InvalidOperationException) { return null; }
    }

    /// <summary>The tray of the version the service uses now, when that is another one. Also goes back after a failed update.</summary>
    string NewerTray()
    {
        using (var key = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\" + name))
        {
            var match = Regex.Match(key == null ? "" : key.GetValue("ImagePath", "").ToString(), "^\"([^\"]+)\"");
            if (!match.Success) return null;
            string folder = Path.GetDirectoryName(match.Groups[1].Value), other = Path.Combine(folder, "PrimosTray.exe");
            return !folder.Equals(Folder, StringComparison.OrdinalIgnoreCase) && File.Exists(other) ? other : null;
        }
    }

    /// <summary>From the shortcut Setup writes. The data folder is closed to Windows users.</summary>
    static string Address()
    {
        string file = Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(Folder)), "Primos.url"); // versions\<version> → Primos
        if (!File.Exists(file)) return null;
        var match = Regex.Match(File.ReadAllText(file), @"^URL=(http://127\.0\.0\.1:\d+/)", RegexOptions.Multiline);
        return match.Success ? match.Groups[1].Value : null;
    }

    static string Health()
    {
        try
        {
            string address = Address();
            if (address == null) return null;
            var request = (HttpWebRequest)WebRequest.Create(address + "api/health");
            request.Timeout = 3000;
            request.Proxy = null;
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream()))
            {
                var match = Regex.Match(reader.ReadToEnd(), "\"database\":\"connected\".*\"version\":\"([\\d.]+)\"");
                return match.Success ? match.Groups[1].Value : null;
            }
        }
        catch (WebException) { return null; }
        catch (IOException) { return null; }
    }

    // ---- Actions ----

    void Open()
    {
        // The server answers with the domain saved in Gestão, or the local address while there is none.
        try { Process.Start(Address() + "api/open"); }
        catch (Exception error) { Say("Não foi possível abrir o Primos. " + error.Message); }
    }

    void Control(string verb, string text, string question)
    {
        if (question != null && !Confirm(question)) return;
        Process process;
        try
        {
            // Windows asks for an administrator here, then the service host does the work.
            process = Process.Start(new ProcessStartInfo(Path.Combine(Folder, "PrimosService.exe"), verb + " " + name)
                { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden });
        }
        catch (Win32Exception error)
        {
            if (error.NativeErrorCode != 1223) Say(error.Message); // 1223: the person answered No to Windows.
            return;
        }
        doing = text;
        start.Enabled = restart.Enabled = stop.Enabled = false;
        SetState("Primos · " + text);
        ThreadPool.QueueUserWorkItem(ignored =>
        {
            process.WaitForExit();
            int code = process.ExitCode;
            process.Dispose();
            try
            {
                menu.BeginInvoke(new Action(() =>
                {
                    doing = null;
                    if (code != 0) Say("O Windows não concluiu o pedido. Tente de novo ou reinicie o computador.");
                    Check();
                }));
            }
            catch (InvalidOperationException) { }
        });
    }

    static bool Confirm(string question)
    {
        // Without a window in front, the question could open behind the browser.
        using (var front = new Form { TopMost = true, ShowInTaskbar = false })
            return MessageBox.Show(front, question, "Primos", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
    }

    void Say(string text) { tray.ShowBalloonTip(10000, "Primos", text, ToolTipIcon.Warning); }

    static Icon Gray(Icon source)
    {
        using (var from = source.ToBitmap())
        using (var to = new Bitmap(from.Width, from.Height, PixelFormat.Format32bppArgb))
        using (var attributes = new ImageAttributes())
        {
            attributes.SetColorMatrix(new ColorMatrix(new[]
            {
                new[] { .3f, .3f, .3f, 0, 0 }, new[] { .59f, .59f, .59f, 0, 0 }, new[] { .11f, .11f, .11f, 0, 0 },
                new[] { 0, 0, 0, 1f, 0 }, new[] { .1f, .1f, .1f, 0, 1f },
            }));
            using (var canvas = Graphics.FromImage(to))
                canvas.DrawImage(from, new Rectangle(0, 0, to.Width, to.Height), 0, 0, from.Width, from.Height, GraphicsUnit.Pixel, attributes);
            return Icon.FromHandle(to.GetHicon()); // Made once and kept while the icon is shown.
        }
    }
}
