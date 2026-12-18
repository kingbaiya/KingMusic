using System;
using System.IO;
using System.IO.Pipes;
using System.Windows.Forms;
using System.Drawing;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Microsoft.Win32;
using System.Security.Principal;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Web.Script.Serialization;
sealed partial class Player {
 const string RunPath=@"Software\Microsoft\Windows\CurrentVersion\Run";
 const string Model=@"Software\Classes\KingMusic.Audio";
 const string SettingsPath=@"Software\KingMusic";
 void CheckUpdates(){
  try{
   string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"KingMusic","Updates");
   string manifest=Path.Combine(folder,"version.txt");
   Version latest;
   if(File.Exists(manifest)&&File.Exists(Path.Combine(folder,"KingMusic-Setup-x64.exe"))&&File.Exists(Path.Combine(folder,"SHA256SUMS.txt"))&&Version.TryParse(File.ReadAllText(manifest).Trim(),out latest)&&latest>new Version(0,4,0))
    Tell("发现本地更新 "+latest+"，可从托盘检查并安装。");
  }catch{}
 }
 static readonly string[] ext={".mp3",".wav",".m4a",".aac",".wma",".flac"};
 static string Quoted {get{return "\""+Application.ExecutablePath+"\"";}}
 static bool Valid(string file){
  try{return !String.IsNullOrEmpty(file)&&file.Length>3&&file[1]==':'&&file[2]=='\\'&&
  new DriveInfo(file.Substring(0,3)).DriveType==DriveType.Fixed&&ext.Contains(Path.GetExtension(file).ToLowerInvariant())&&File.Exists(file);}
  catch{return false;}
 }
 void ShellMenu(ContextMenuStrip m){
  if(smoke)return;
  using(var run=Registry.CurrentUser.OpenSubKey(RunPath))
  Check(m,"登录 Windows 时启动",run!=null&&(string)run.GetValue("KingMusic")==Quoted,b=>{
   using(var k=Registry.CurrentUser.CreateSubKey(RunPath)){if(b)k.SetValue("KingMusic",Quoted);else k.DeleteValue("KingMusic",false);}
  });
  using(var key=Registry.CurrentUser.OpenSubKey(Model))
  Check(m,"添加打开方式和文件右键菜单",key!=null&&(string)key.GetValue("Owner")==Application.ExecutablePath,RegisterFiles);
  using(var key=Registry.CurrentUser.OpenSubKey(SettingsPath)){
  bool auto=key!=null&&Convert.ToString(key.GetValue("Updates"))=="1";
  Check(m,"启动时检查本地更新目录",auto,b=>{using(var k=Registry.CurrentUser.CreateSubKey(SettingsPath))k.SetValue("Updates",b?1:0);if(b)CheckUpdates();});
  if(auto)CheckUpdates();
 }
 m.Items.Add("检查本地更新包…",null,delegate{Upgrade();});
  m.Items.Add(new ToolStripSeparator());
 }
 void RegisterFiles(bool on){
  string cmd=Quoted+" \"%1\"";
  foreach(string e in ext){
   string open=@"Software\Classes\"+e+@"\OpenWithProgids";
   using(var k=Registry.CurrentUser.CreateSubKey(open)){if(on)k.SetValue("KingMusic.Audio","");else k.DeleteValue("KingMusic.Audio",false);}
   foreach(string action in new[]{"Play","Add"}){
    string verb=@"Software\Classes\SystemFileAssociations\"+e+@"\shell\KingMusic"+action;
    if(!on){Registry.CurrentUser.DeleteSubKeyTree(verb,false);continue;}
    using(var k=Registry.CurrentUser.CreateSubKey(verb)){
     k.SetValue("",action=="Add"?"加入 KingMusic 队列":"用 KingMusic 播放");k.SetValue("Icon",Quoted);
     using(var c=k.CreateSubKey("command"))c.SetValue("",action=="Add"?Quoted+" --add \"%1\"":cmd);
    }
   }
  }
  if(on){using(var k=Registry.CurrentUser.CreateSubKey(Model)){
   k.SetValue("","KingMusic 音频");k.SetValue("Owner",Application.ExecutablePath);
   using(var c=k.CreateSubKey(@"shell\open\command"))c.SetValue("",cmd);
  }}else Registry.CurrentUser.DeleteSubKeyTree(Model,false);
  SHChangeNotify(0x08000000,0,IntPtr.Zero,IntPtr.Zero);
 }
 [DllImport("shell32.dll")]static extern void SHChangeNotify(int a,int b,IntPtr c,IntPtr d);
 async void Upgrade(){
  using(var file=new OpenFileDialog{InitialDirectory=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"KingMusic","Updates"),Title="选择可信来源的安装包和同目录 SHA256SUMS.txt",Filter="KingMusic 安装程序|KingMusic-Setup*.exe"}){
   if(file.ShowDialog(this)!=DialogResult.OK)return;
   try{
    string path=file.FileName;
    var expected=File.ReadAllLines(Path.Combine(Path.GetDirectoryName(path),"SHA256SUMS.txt"));
    using(var stream=File.OpenRead(path)){
     string digest=await Task.Run(()=>{using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","");});
     if(!expected.Contains(digest+"  "+Path.GetFileName(path),StringComparer.OrdinalIgnoreCase))throw new IOException();
     if(MessageBox.Show(this,"文件校验一致。校验不能确认发布者身份。仅在确认安装包来源可信时继续。\n"+path+"\n退出并启动安装程序？","KingMusic 更新",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
     Process.Start(new ProcessStartInfo(path){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(path)});
     exiting=true;Close();
    }
   }catch{Tell("未找到校验文件、校验不一致或安装程序无法运行。");}
  }
 }
 static string Pipe {get{return "KingMusic-"+WindowsIdentity.GetCurrent().User.Value+"-"+(File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"portable.flag"))?"portable":"project");}}
 static int Forward(string[] args){
  if(args.Contains("--smoke"))return 2;
  try{using(var client=new NamedPipeClientStream(".",Pipe,PipeDirection.Out,PipeOptions.None,TokenImpersonationLevel.Identification)){
    client.Connect(2200);using(var w=new BinaryWriter(client))w.Write(new JavaScriptSerializer().Serialize(args));
  }return 0;}catch{return 2;}
 }
 volatile NamedPipeServerStream listener;
 void Listen(){
  Task.Run(()=>{while(!exiting)try{
   var acl=new PipeSecurity();acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User,PipeAccessRights.FullControl,AccessControlType.Allow));
   using(var pipe=new NamedPipeServerStream(Pipe,PipeDirection.In,1,PipeTransmissionMode.Byte,PipeOptions.None,4096,4096,acl)){
    listener=pipe;pipe.WaitForConnection();
    string raw=new BinaryReader(pipe).ReadString();
    if(raw.Length<=16000){string[] args=new JavaScriptSerializer().Deserialize<string[]>(raw);
     BeginInvoke((Action)(()=>HandleFiles(new[]{""}.Concat(args).ToArray())));}
   }
  }catch{if(!exiting)System.Threading.Thread.Sleep(250);}});
 }
 async void HandleFiles(string[] args){
  if(args.Length<=1){if(!Visible)Restore();return;}
  if(last==null){await Task.Delay(1000);if(last==null||exiting)return;}
  bool add=args[1]=="--add";
  foreach(string file in args.Skip(1).Where(Valid)){
   try{
    string name=Path.GetFullPath(file);
    string root=Path.GetFullPath(Path.Combine(project,@"..\Music"))+"\\";
    if(name.StartsWith(root,StringComparison.OrdinalIgnoreCase)){
     string relative=name.Substring(root.Length);
     string result=await view.CoreWebView2.ExecuteScriptAsync("window.kingDesktop?.file("+json.Serialize(relative)+","+(add?"true":"false")+")");
     if(result=="true"){if(!add)StopAudio();continue;}
    }
    if(add&&output!=null){pending.Enqueue(name);Tell("已加入原生播放队列");}
    else PlayFile(name,0);
   }catch{Tell("无法播放该文件。");}
  }
 }
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode,Pack=8)]
 struct Thumb{
  public uint mask,id,bitmap; public IntPtr icon;
  [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string tip;
  public uint flags;
 }
 [ComImport,Guid("56FDF344-FD6D-11D0-958A-006097C9A090")]class TaskbarObject{}
 [ComImport,Guid("EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface ShellBar{
  void HrInit();void AddTab(IntPtr h);void DeleteTab(IntPtr h);void ActivateTab(IntPtr h);void SetActiveAlt(IntPtr h);
  void MarkFullscreenWindow(IntPtr h,bool f);
  void SetProgressValue(IntPtr h,ulong value,ulong total);
  void SetProgressState(IntPtr h,uint state);
  void RegisterTab(IntPtr a,IntPtr b);void UnregisterTab(IntPtr a);void SetTabOrder(IntPtr a,IntPtr b);void SetTabActive(IntPtr a,IntPtr b,uint c);
  void ThumbBarAddButtons(IntPtr h,uint n,[MarshalAs(UnmanagedType.LPArray,SizeParamIndex=1)]Thumb[] b);
 }
 ShellBar taskbar;
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int RegisterWindowMessage(string name);
 [DllImport("user32.dll")]static extern bool DestroyIcon(IntPtr icon);
 static readonly int created=RegisterWindowMessage("TaskbarButtonCreated");
 bool added;
 void HandleShell(Message m){
  if(smoke)return;
  if(m.Msg==created)added=false;
  if(m.Msg==0x111&&((m.WParam.ToInt64()>>16)&65535)==0x1800){
   int i=(int)(m.WParam.ToInt64()&65535)-80;
   if(i>=0&&i<3)ControlDeck(new[]{"prev","toggle","next"}[i]);
  }
 }
 void Taskbar(Snapshot d){
  if(!Visible)return;
  try{
   if(taskbar==null){taskbar=(ShellBar)new TaskbarObject();taskbar.HrInit();}
   if(!added){
    var b=new Thumb[3];
    try{
     for(int i=0;i<3;i++)using(var bmp=new Bitmap(32,32))using(var g=Graphics.FromImage(bmp))using(var font=new Font("Segoe UI Symbol",15)){
      g.DrawString(new[]{"◀","Ⅱ▶","▶"}[i],font,Brushes.White,0,1);
      b[i]=new Thumb{mask=6,id=(uint)(80+i),icon=bmp.GetHicon(),tip=new[]{"上一首","播放 / 暂停","下一首"}[i]};
     }
     taskbar.ThumbBarAddButtons(Handle,3,b);added=true;
    }finally{foreach(var x in b)if(x.icon!=IntPtr.Zero)DestroyIcon(x.icon);}
   }
   taskbar.SetProgressState(Handle,d.duration>0?(d.playing?2u:8u):0u);
   if(d.duration>0)taskbar.SetProgressValue(Handle,(ulong)(1000*Math.Min(d.position,d.duration)),(ulong)(1000*d.duration));
  }catch{}
 }
 void CloseShell(){try{if(listener!=null)listener.Dispose();if(taskbar!=null)Marshal.ReleaseComObject(taskbar);}catch{}}
}