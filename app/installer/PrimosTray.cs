// Icon beside the Windows clock: shows whether Primos is running, opens it and controls its service.
// Built by scripts/package.ts like PrimosService.cs (C# 5). Setup starts it at sign-in for every Windows user.
// It has no special access: state comes from the service list and /api/health, and changes ask for an administrator.
// Usage: PrimosTray.exe [service name] [replace]
// Setup also copies it to the Primos folder as Primos.exe, which the shortcuts open: see Opener.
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
    // versions\<version> → Primos. Primos.exe is already there.
    static readonly string Root = Path.GetFileName(Path.GetDirectoryName(Folder)) == "versions" ? Path.GetDirectoryName(Path.GetDirectoryName(Folder)) : Folder;
    readonly string name;
    readonly NotifyIcon tray = new NotifyIcon();
    readonly ContextMenuStrip menu = new ContextMenuStrip();
    readonly ToolStripLabel state = new ToolStripLabel();
    readonly ToolStripMenuItem open, start, restart, stop;
    readonly Icon working, idle;
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 5000 };
    bool checking;
    string doing; // What the person asked for, while it runs.

    [DllImport("user32.dll")] internal static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        bool opening = Folder == Root;
        string name = args.Length > 0 ? args[0] : opening ? Path.GetFileName(Root) : "Primos";
        if (!Regex.IsMatch(name, @"^\w+$") || !Environment.UserInteractive) return 1;
        if (opening) return Opener.Run(name);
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

    internal class Seen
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
            try { seen = Look(name); }
            catch (Exception) { seen = new Seen { Text = "Estado desconhecido" }; }
            try { menu.BeginInvoke(new Action(() => { checking = false; Show(seen); })); }
            catch (InvalidOperationException) { } // Closing.
        });
    }

    internal static Seen Look(string name)
    {
        var service = Status(name);
        var seen = new Seen { Installed = service != null, Stopped = service == ServiceControllerStatus.Stopped, Version = Health(), Newer = NewerTray(name) };
        var updater = Status(name + "Updater");
        seen.Busy = (updater != null && updater != ServiceControllerStatus.Stopped) || Installing();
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

    /// <summary>The installer keeps its list of steps open while it changes versions. One left by a power failure can be opened.</summary>
    static bool Installing()
    {
        string file = Path.Combine(Root, "update-steps.txt");
        if (!File.Exists(file)) return false;
        try { using (new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read)) return false; }
        catch (FileNotFoundException) { return false; }
        catch (IOException) { return true; }
        catch (UnauthorizedAccessException) { return false; }
    }

    /// <summary>The folder of the version the service uses now.</summary>
    static string ServiceFolder(string name)
    {
        using (var key = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\" + name))
        {
            var match = Regex.Match(key == null ? "" : key.GetValue("ImagePath", "").ToString(), "^\"([^\"]+)\"");
            return match.Success ? Path.GetDirectoryName(match.Groups[1].Value) : null;
        }
    }

    /// <summary>The tray of the version the service uses now, when that is another one. Also goes back after a failed update.</summary>
    static string NewerTray(string name)
    {
        string folder = ServiceFolder(name);
        if (folder == null || folder.Equals(Folder, StringComparison.OrdinalIgnoreCase)) return null;
        string other = Path.Combine(folder, "PrimosTray.exe");
        return File.Exists(other) ? other : null;
    }

    /// <summary>Asks Windows for an administrator, then the service host does the work. Null when the person answered No.</summary>
    internal static Process Elevate(string verb, string name)
    {
        try
        {
            return Process.Start(new ProcessStartInfo(Path.Combine(ServiceFolder(name) ?? Folder, "PrimosService.exe"), verb + " " + name)
                { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden });
        }
        catch (Win32Exception error)
        {
            if (error.NativeErrorCode == 1223) return null;
            throw;
        }
    }

    /// <summary>From the shortcut Setup writes. The data folder is closed to Windows users.</summary>
    static string Address()
    {
        string file = Path.Combine(Root, "Primos.url");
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
        try { Browse(); }
        catch (Exception error) { Say("Não foi possível abrir o Primos. " + error.Message); }
    }

    /// <summary>The server answers with the domain saved in Gestão, or the local address while there is none.</summary>
    internal static void Browse() { Process.Start(Address() + "api/open"); }

    void Control(string verb, string text, string question)
    {
        if (question != null && !Confirm(question)) return;
        Process process;
        try { process = Elevate(verb, name); }
        catch (Win32Exception error) { Say(error.Message); return; }
        if (process == null) return;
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

/// <summary>
/// What the shortcuts open. With Primos running it only opens the browser. Otherwise a window says what is happening, asks
/// Windows to start a stopped service, and opens the browser once Primos answers.
/// </summary>
class Opener : Form
{
    const int Patience = 180; // Seconds. The first start after a power failure may repair the database.
    readonly string name;
    readonly Label text = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft };
    readonly ProgressBar bar = new ProgressBar { Style = ProgressBarStyle.Marquee, Dock = DockStyle.Fill, Margin = new Padding(3, 0, 3, 20) };
    readonly Button again = new Button(), close = new Button { Text = "Fechar" };
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 1000 };
    DateTime limit = DateTime.UtcNow.AddSeconds(Patience);
    bool checking, starting, waiting = true;
    int stopped = 2; // Checks in a row. Found stopped at first, it starts at once. A restart passes through here for a moment.

    public static int Run(string name)
    {
        using (var single = new Mutex(false, @"Local\PrimosOpen-" + name))
        {
            try { if (!single.WaitOne(0)) return 0; } // The window is already there.
            catch (AbandonedMutexException) { }
            PrimosTray.SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var seen = PrimosTray.Look(name);
            if (seen.Version == null || !Browse()) Application.Run(new Opener(name));
            single.ReleaseMutex();
        }
        return 0;
    }

    static bool Browse()
    {
        try { PrimosTray.Browse(); return true; }
        catch (Exception) // Its message follows the language of Windows.
        {
            MessageBox.Show("Não foi possível abrir o navegador.", "Primos", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return false;
        }
    }

    Opener(string name)
    {
        this.name = name;
        Text = "Primos";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font(SystemFonts.MessageBoxFont.FontFamily, 12);
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(460, 210);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        var buttons = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, Dock = DockStyle.Fill, Margin = Padding.Empty };
        foreach (var button in new[] { again, close })
        {
            button.AutoSize = true;
            button.MinimumSize = new Size(120, 52); // For touch screens.
            button.Margin = new Padding(12, 0, 0, 0);
            buttons.Controls.Add(button);
        }
        var rows = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(20), ColumnCount = 1, RowCount = 3 };
        rows.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        rows.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        rows.RowStyles.Add(new RowStyle(SizeType.Absolute, 40));
        rows.RowStyles.Add(new RowStyle(SizeType.Absolute, 54));
        rows.Controls.Add(text, 0, 0);
        rows.Controls.Add(bar, 0, 1);
        rows.Controls.Add(buttons, 0, 2);
        Controls.Add(rows);
        CancelButton = close;
        close.Click += (sender, e) => Close();
        again.Click += (sender, e) => { stopped = 2; Wait("Abrindo o Primos…"); Check(); };
        timer.Tick += (sender, e) => Check();
        Wait("Abrindo o Primos…");
        Shown += (sender, e) => { Activate(); timer.Start(); Check(); };
    }

    void Wait(string message)
    {
        waiting = true;
        limit = DateTime.UtcNow.AddSeconds(Patience);
        text.Text = message;
        bar.Visible = true;
        again.Visible = false;
    }

    /// <summary>Gestão cannot tell this one: neither version opened.</summary>
    static string Reason(string usual)
    {
        try
        {
            if (File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "update-result.json")).Contains("\"outcome\":\"closed\""))
                return "A atualização não terminou. Os dados estão guardados neste computador. Reinicie o computador e, se repetir, chame o suporte.";
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return usual;
    }

    void Ask(string message, string action)
    {
        waiting = false;
        text.Text = message;
        bar.Visible = false;
        again.Text = action;
        again.Visible = true;
        again.Focus();
    }

    void Check()
    {
        if (checking || starting) return;
        checking = true;
        ThreadPool.QueueUserWorkItem(ignored =>
        {
            PrimosTray.Seen seen = null;
            try { seen = PrimosTray.Look(name); } catch (Exception) { } // The next check tries again.
            try { BeginInvoke(new Action(() => { checking = false; Show(seen); })); }
            catch (InvalidOperationException) { } // Closed.
        });
    }

    void Show(PrimosTray.Seen seen)
    {
        if (seen == null || starting) return;
        // Also when someone started it another way while this window was asking.
        if (seen.Version != null) { timer.Stop(); Browse(); Close(); return; }
        if (!waiting) return;
        stopped = seen.Stopped && !seen.Busy ? stopped + 1 : 0;
        if (seen.Busy) { Wait("Atualizando o Primos…"); return; }
        if (!seen.Installed) { Ask("O Primos não está instalado neste computador.", "Tentar de novo"); return; }
        if (stopped == 3) { StartService(); return; }
        if (DateTime.UtcNow > limit) { Ask(Reason("O Primos não respondeu. Tente de novo ou reinicie o computador."), "Tentar de novo"); return; }
        text.Text = seen.Stopped ? "Iniciando o Primos…" : seen.Text == "Parando…" ? "O Primos está parando…" : "Iniciando o Primos…";
    }

    void StartService()
    {
        starting = true;
        Wait("Iniciando o Primos…");
        Refresh();
        Process process;
        try { process = PrimosTray.Elevate("start", name); }
        catch (Win32Exception) { starting = false; Ask("Não foi possível iniciar o Primos. Tente de novo ou reinicie o computador.", "Tentar de novo"); return; }
        if (process == null) { starting = false; Ask("O Primos está parado.", "Iniciar Primos"); return; }
        ThreadPool.QueueUserWorkItem(ignored =>
        {
            process.WaitForExit();
            int code = process.ExitCode;
            process.Dispose();
            try
            {
                BeginInvoke(new Action(() =>
                {
                    starting = false;
                    if (code != 0) Ask(Reason("O Windows não iniciou o Primos. Tente de novo ou reinicie o computador."), "Tentar de novo");
                    else Check();
                }));
            }
            catch (InvalidOperationException) { }
        });
    }
}
