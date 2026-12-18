using System;
using System.Windows.Forms;
using System.IO;
using System.Net;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
using System.Runtime.InteropServices;

sealed partial class Player : Form {
 [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h,int id,uint mod,uint key);
 [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
 readonly WebView2 view=new WebView2();
 readonly NotifyIcon tray=new NotifyIcon();
 readonly bool smoke;
 readonly string project,origin;
 readonly bool portable;
 readonly string instance=Guid.NewGuid().ToString("N");
 Process host;
 bool exiting;
 readonly Label status=new Label();
 [STAThread] static int Main(string[] args){
  bool first;
  using(var one=new Mutex(true,"Local\\KingMusicWin_"+(File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"portable.flag"))?"Portable":"Project"),out first)){
   if(!first)return Forward(args);
   Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
   Application.Run(new Player(Array.IndexOf(args,"--smoke")>=0));
   return Environment.ExitCode;
  }
 }
 Player(bool check){
  smoke=check;
  string dir=AppDomain.CurrentDomain.BaseDirectory;
  portable=File.Exists(Path.Combine(dir,"portable.flag"));
  project=Path.GetFullPath(Path.Combine(dir,portable?"Project":@"..\.."));
  origin=portable?"http://127.0.0.1:17323/":"http://127.0.0.1:17322/";
  Text="KingMusic";BackColor=Color.FromArgb(14,19,26);ForeColor=Color.White;
  Size=new Size(1360,880);MinimumSize=new Size(680,480);StartPosition=FormStartPosition.CenterScreen;
  Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  status.Text="KingMusic   ·   正在打开私人曲库…";status.TextAlign=ContentAlignment.MiddleCenter;status.Dock=DockStyle.Fill;
  Controls.Add(status);view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;Controls.Add(view);
  if(smoke){Opacity=0;ShowInTaskbar=false;Environment.ExitCode=3;}
  tray.Icon=Icon;tray.Text="KingMusic";tray.Visible=!smoke;
  tray.DoubleClick+=delegate{Restore();};
  var menu=new ContextMenuStrip();
  menu.Items.Add("打开 KingMusic",null,delegate{Restore();});
  menu.Items.Add("播放 / 暂停",null,delegate{Toggle();});
  NativeMenu(menu);menu.Items.Add("退出",null,delegate{exiting=true;Close();});
  tray.ContextMenuStrip=menu;
  Shown+=async delegate{await Start();};
 }
 void Restore(){Show();WindowState=FormWindowState.Normal;Activate();}
 void Toggle(){ControlDeck("toggle");}
 protected override void WndProc(ref Message m){HandleShell(m);if(m.Msg==0x312&&m.WParam.ToInt32()==71)Toggle();base.WndProc(ref m);}
 protected override void OnFormClosing(FormClosingEventArgs e){
  if(!exiting&&!smoke&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;Hide();return;}
  UnregisterHotKey(Handle,71);ShutdownNative();tray.Dispose();view.Dispose();
  if(host!=null&&portable){try{host.StandardInput.Close();}catch{}}
  base.OnFormClosing(e);
 }
 bool Ready(){
  try{using(var client=new WebClient()){client.Proxy=null;return client.DownloadString(origin).Contains("<title>KingMusic")&&(!portable||client.ResponseHeaders["X-King-Instance"]==instance);}}catch{return false;}
 }
 async Task Start(){
 try{
  if(!smoke&&!RegisterHotKey(Handle,71,0x4003,0x20))tray.Text="KingMusic · 播放快捷键已被占用";
  if(portable||!(await Task.Run((Func<bool>)Ready))){
   var p=new ProcessStartInfo(Path.Combine(project,"node.exe"),portable?"desktop-host.mjs":"start.mjs --check"){
    WorkingDirectory=project,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=portable,RedirectStandardOutput=false};
   if(portable)p.EnvironmentVariables["KING_INSTANCE"]=instance;
   host=Process.Start(p);
   if(portable){
    int i=0;while(!await Task.Run((Func<bool>)Ready)){if(host.HasExited||i++>90)throw new Exception("无法启动便携曲库，请检查 17323 端口与目录写入权限。");await Task.Delay(300);}
   }else{int i=0;while(!await Task.Run((Func<bool>)Ready)){if(i++>100)throw new Exception("无法连接本机音乐服务。");await Task.Delay(300);}}
  }
  string identity;
  using(var hash=System.Security.Cryptography.SHA256.Create())identity=BitConverter.ToString(hash.ComputeHash(System.Text.Encoding.UTF8.GetBytes(project.ToUpperInvariant()))).Replace("-","").Substring(0,16);
  string profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"KingMusic",smoke?"Diagnostics":(portable?"PortableView-":"PlayerView-")+identity);
  var env=await CoreWebView2Environment.CreateAsync(null,profile);
  await view.EnsureCoreWebView2Async(env);
  var core=view.CoreWebView2;
  core.Settings.AreHostObjectsAllowed=false;
  core.Settings.IsWebMessageEnabled=false;
  core.NavigationStarting+=(s,e)=>{if(!e.Uri.StartsWith(origin,StringComparison.Ordinal))e.Cancel=true;};
  core.NewWindowRequested+=(s,e)=>{
   e.Handled=true;Uri u;
   if(e.IsUserInitiated&&Uri.TryCreate(e.Uri,UriKind.Absolute,out u)&&u.Scheme=="https")Process.Start(new ProcessStartInfo(u.AbsoluteUri){UseShellExecute=true});
  };
  view.BringToFront();core.Navigate(origin);if(!smoke)SetupNative();
  if(smoke){
   for(int i=0;i<90;i++){await Task.Delay(250);
    if(await core.ExecuteScriptAsync("typeof window.kingDesktop?.snapshot()?.id==='string' && !!document.querySelector('main') && !!document.querySelector('footer')")=="true"){Environment.ExitCode=0;break;}
   }
   Close();
  }
 }catch(Exception ex){
  if(smoke){File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"smoke.log"),ex.ToString());Environment.ExitCode=4;Close();return;}
  status.BringToFront();status.Text="KingMusic 启动失败，检查 WebView2 运行时与本机服务后重试。\n"+ex.Message;exiting=true;
 }
 }
}