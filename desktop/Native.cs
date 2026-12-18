using System;
using System.IO;
using System.Net;
using System.Text;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using NAudio.Wave;
using NAudio.CoreAudioApi;
using Microsoft.Win32;

sealed partial class Player {
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 readonly Timer timer=new Timer{Interval=480};
 public sealed class Snapshot {
  public string relative {get;set;} public string title {get;set;} public string artist {get;set;} public string lyric {get;set;} public string id {get;set;}
  public bool playing;
  public double position {get;set;} public double duration {get;set;} public double volume {get;set;}
 }
 Snapshot last;
 Form mini,lyrics;
 Label track,line;
 bool polling,locked,exclusive;
 string device;
 readonly Queue<string> pending=new Queue<string>();
 AudioFileReader reader;
 WasapiOut output;
 MMDevice speaker;
 string external;
 void Tell(string t){tray.ShowBalloonTip(3800,"KingMusic",t,ToolTipIcon.Info);}
 void NativeMenu(ContextMenuStrip m){
  m.Items.Add("上一首",null,delegate{ControlDeck("prev");});
  m.Items.Add("下一首",null,delegate{ControlDeck("next");});
  m.Items.Add(new ToolStripSeparator());
  m.Items.Add("迷你播放器",null,delegate{ShowFloat(false);});
  m.Items.Add("桌面歌词",null,delegate{ShowFloat(true);});
  Check(m,"锁定歌词并穿透鼠标",false,b=>{locked=b;LockLine();});
  var audio=new ToolStripMenuItem("原生输出 · 本地单曲");
  audio.DropDownOpening+=delegate{
   audio.DropDownItems.Clear();
   audio.DropDownItems.Add("用所选声卡播放当前曲目",null,delegate{NativeCurrent();});
   audio.DropDownItems.Add("停止原生输出",null,delegate{StopAudio();pending.Clear();});
   var mode=new ToolStripMenuItem("WASAPI 独占模式"){Checked=exclusive,CheckOnClick=true};
   mode.Click+=delegate{exclusive=mode.Checked;};audio.DropDownItems.Add(mode);
   audio.DropDownItems.Add(new ToolStripSeparator());
   audio.DropDownItems.Add(new ToolStripMenuItem("系统默认",null,delegate{device=null;}){Checked=device==null});
   try{using(var en=new MMDeviceEnumerator()){
    foreach(var d in en.EnumerateAudioEndPoints(DataFlow.Render,DeviceState.Active)){
     string id=d.ID,name=d.FriendlyName;d.Dispose();
     audio.DropDownItems.Add(new ToolStripMenuItem(name,null,delegate{device=id;}){Checked=device==id});
    }
   }}catch{Tell("无法读取系统声卡");}
  };
  m.Items.Add(audio);
  ShellMenu(m);
 }
 void Check(ContextMenuStrip m,string title,bool initial,Action<bool> fn){
  var item=new ToolStripMenuItem(title){CheckOnClick=true,Checked=initial};
  item.Click+=delegate{try{fn(item.Checked);}catch{item.Checked=!item.Checked;Tell("设置未保存，请检查当前用户权限。");}};
  m.Items.Add(item);
 }
 void ControlDeck(string action){
  if(output!=null){
   if(action=="toggle"){if(output.PlaybackState==PlaybackState.Playing)output.Pause();else output.Play();return;}
   if(action=="next"&&pending.Count>0){NextFile();return;}
   StopAudio();
  }
  if(view.CoreWebView2!=null)view.CoreWebView2.ExecuteScriptAsync("window.kingDesktop?.run({kind:"+json.Serialize(action)+"})");
 }
 const int ExStyle=-20;
 [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h,int i);
 [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h,int i,int v);
 void LockLine(){if(lyrics!=null&&!lyrics.IsDisposed){var h=lyrics.Handle;int val=GetWindowLong(h,ExStyle);SetWindowLong(h,ExStyle,locked?val|32:val&~32);}}
 void ShowFloat(bool words){
  var old=words?lyrics:mini;
  if(old!=null&&!old.IsDisposed){old.Close();return;}
  var area=Screen.FromControl(this).WorkingArea;
  Form f=new Form{FormBorderStyle=FormBorderStyle.None,ShowInTaskbar=false,TopMost=true,StartPosition=FormStartPosition.Manual,Size=new Size(Math.Min(area.Width,words?960:398),words?98:82),BackColor=words?Color.Fuchsia:BackColor};
  f.Location=words?new Point(area.Left+(area.Width-f.Width)/2,area.Bottom-158):new Point(area.Right-f.Width-18,area.Bottom-116);
  Label text=new Label{Text="KingMusic",TextAlign=ContentAlignment.MiddleCenter,Font=new Font("Microsoft YaHei UI",words?21:10,FontStyle.Bold),ForeColor=Color.FromArgb(99,241,200),Width=f.Width,Height=words?98:40,AutoEllipsis=true};
  Point start=Point.Empty; text.MouseDown+=(s,e)=>{start=e.Location;};
  text.MouseMove+=(s,e)=>{if(e.Button==MouseButtons.Left){f.Left+=e.X-start.X;f.Top+=e.Y-start.Y;}};
  text.DoubleClick+=delegate{Restore();};f.Controls.Add(text);
  if(words){view.CoreWebView2.ExecuteScriptAsync("window.kingDesktop?.showLyrics(true)");f.FormClosed+=delegate{if(!exiting&&view.CoreWebView2!=null)view.CoreWebView2.ExecuteScriptAsync("window.kingDesktop?.showLyrics(false)");};f.TransparencyKey=Color.Fuchsia;lyrics=f;line=text;}
  else{
   mini=f;track=text;
   int n=0;
   foreach(string action in new[]{"prev","toggle","next","lyrics","close"}){
    Button b=new Button{Text=new[]{"上一首","播 / 停","下一首","歌词","收起"}[n],FlatStyle=FlatStyle.Flat,ForeColor=Color.White,Location=new Point(6+n*78,43),Size=new Size(74,32)};
    b.FlatAppearance.BorderSize=0;b.Click+=delegate{if(action=="close")f.Close();else if(action=="lyrics")ShowFloat(true);else ControlDeck(action);};n++;f.Controls.Add(b);
   }
  }
  f.Show();if(words)LockLine();
 }
 void NativeCurrent(){
  if(last==null||String.IsNullOrEmpty(last.relative)){Tell("请先选择一首本地歌曲。");return;}
  string root=Path.GetFullPath(Path.Combine(project,@"..\Music"))+Path.DirectorySeparatorChar;
  string file=Path.GetFullPath(Path.Combine(root,last.relative));
  if(file.StartsWith(root,StringComparison.OrdinalIgnoreCase)&&Valid(file))PlayFile(file,last.position);
  else Tell("只能使用当前曲库中的本地文件。");
 }
 void PlayFile(string path,double pos){
  StopAudio();
  try{
   using(var devices=new MMDeviceEnumerator()){speaker=device==null?devices.GetDefaultAudioEndpoint(DataFlow.Render,Role.Multimedia):devices.GetDevice(device);}
   reader=new AudioFileReader(path);
   if(pos>0&&pos<reader.TotalTime.TotalSeconds)reader.CurrentTime=TimeSpan.FromSeconds(pos);
   reader.Volume=(float)(last!=null?Math.Min(1,Math.Max(0,last.volume)):0.55);
   output=new WasapiOut(speaker,exclusive?AudioClientShareMode.Exclusive:AudioClientShareMode.Shared,true,150);
   output.Init(reader);external=Path.GetFileNameWithoutExtension(path);
   var local=output;
   output.PlaybackStopped+=(s,e)=>{if(local==output&&!exiting)BeginInvoke((Action)(()=>{if(local==output){if(e.Exception!=null)Tell("声卡输出中断");NextFile();}}));};
   view.CoreWebView2.ExecuteScriptAsync("window.kingDesktop?.run({kind:'pause'})");
   output.Play();
  }catch{StopAudio();Tell("原生播放失败，请检查声卡、文件格式或关闭独占模式。");}
 }
 void StopAudio(){
  var sound=output;output=null;
  if(sound!=null){try{sound.Stop();}catch{}sound.Dispose();}
  if(reader!=null){reader.Dispose();reader=null;}
  if(speaker!=null){speaker.Dispose();speaker=null;}
 }
 void NextFile(){StopAudio();if(pending.Count>0)PlayFile(pending.Dequeue(),0);}
 void SetupNative(){
  Listen();string[] args=Environment.GetCommandLineArgs();
  timer.Tick+=async delegate{
   if(polling||exiting)return;polling=true;
   try{
    var raw=await view.CoreWebView2.ExecuteScriptAsync("window.kingDesktop?.snapshot()");
    if(exiting||raw=="null")return;
    last=json.Deserialize<Snapshot>(raw);
    if(last==null)return;
    if(args!=null){HandleFiles(args);args=null;}
    var d=last;
    if(output!=null){
     if(d.playing&&reader.CurrentTime.TotalSeconds>1){StopAudio();pending.Clear();}
     else{reader.Volume=(float)d.volume;d=new Snapshot{title=external,artist="WASAPI",playing=output.PlaybackState==PlaybackState.Playing,duration=reader.TotalTime.TotalSeconds,position=reader.CurrentTime.TotalSeconds};}
    }
    string title=d.title+"   ·   "+d.artist;
    if(track!=null&&!track.IsDisposed)track.Text=title;
    if(line!=null&&!line.IsDisposed)line.Text=String.IsNullOrWhiteSpace(d.lyric)?title:d.lyric;
    Taskbar(d);
   }catch{}finally{polling=false;}
  };timer.Start();
 }
 void ShutdownNative(){timer.Stop();timer.Dispose();StopAudio();if(lyrics!=null)lyrics.Dispose();if(mini!=null)mini.Dispose();CloseShell();}
}