import React, { useMemo, useState } from 'react';
import { tasteProfile, runtimeProfile } from './insights.mjs';
import { profileStatus, flushProfile } from '../state/profile-client.mjs';
import { request } from '../state/client.mjs';
export function Recommendations({
  events,
  likes,
  history,
  songs,
  focus,
  save,
  day,
}) {
  const profile = useMemo(
    () => tasteProfile(events, likes, history),
    [events, likes, history],
  );
  return (
    <details className="kmWorkshop kmDeep">
      <summary>听歌画像与推荐理由</summary>
      <div className="kmTools">
        {profile.top.map(([name, time]) => (
          <button key={name} className="kmPill" onClick={() => focus(name)}>
            {name} · {Math.max(1, Math.round(time / 60))} 分钟
          </button>
        ))}
        {!profile.top.length && (
          <span>听歌记录积累后会显示近 90 天常听歌手</span>
        )}
      </div>
      <p>
        根据喜欢、最近播放和歌手收听时长展示推荐线索。点击歌手可筛选本组作品。
      </p>
      {songs.slice(0, 10).map((t) => (
        <div className="kmMetric" key={t.id}>
          <strong>{t.title}</strong>
          <small>{t.artist}</small>
          <span>{profile.reason(t)}</span>
        </div>
      ))}
      <button
        disabled={!songs.length}
        className="soft"
        onClick={() => save('私人精选 · ' + day, songs)}
      >
        保存今日私人歌单
      </button>
    </details>
  );
}
export function ServiceHealth({ stats }) {
  const [snapshot, set] = useState(null),
    [note, warn] = useState('');
  const data = runtimeProfile(stats);
  return (
    <div className="kmDeep">
      <p>
        {data.count} 条请求与事件 · 异常 {data.errors} 次 · 95% 耗时不超过{' '}
        {data.p95} ms
      </p>
      <button
        className="soft"
        disabled={note === '检查中…'}
        onClick={async () => {
          warn('检查中…');
          try {
            await flushProfile();
            set(await request('/service-health', {}));
            warn('');
          } catch (e) {
            warn(e.message);
          }
        }}
      >
        检查本地服务
      </button>
      <p role="status">
        {note ||
          (snapshot &&
            '数据库' +
              (snapshot.sqlite ? '正常' : '检查异常') +
              ' · 服务内存 ' +
              snapshot.memory +
              ' MB · 正在写入 ' +
              snapshot.pending +
              ' · 等待 ' +
              snapshot.waiting + (snapshot.tasks?' · 后台执行 '+snapshot.tasks.busy+' · 排队 '+snapshot.tasks.waiting+' · 完成 '+snapshot.tasks.done+' · 失败 '+snapshot.tasks.failed:'') +
              ' · 已运行 ' +
              Math.floor(snapshot.uptime / 60) +
              ' 分钟')}
      </p>
      {snapshot?.database?.beforeUpgrade && (
        <p>升级前备份 · data/{snapshot.database.beforeUpgrade}</p>
      )}
      {snapshot?.database?.cacheFallback && (
        <p role="status">公共缓存文件无法使用，已临时切换到内存缓存。</p>
      )}
      {snapshot?.sources?.length > 0 && (
        <details>
          <summary>音源模块 · {snapshot.sources.length} 个平台</summary>
          <small>以下为已接入的功能，可用性和授权按具体歌曲确认。</small>
          {snapshot.sources.map((s) => (
            <p key={s.key}>
              {s.label} · {s.catalogs.length} 个搜索入口 · {s.routes.length}{' '}
              条播放线路 · 歌词{s.member ? ' · 账号授权' : ''}
              {s.download ? ' · 下载检查' : ''}
            </p>
          ))}
        </details>
      )}
      {snapshot?.personal && (
        <p>
          {profileStatus()} · {snapshot.personal.records}{' '}
          项偏好、播放状态和个人文档
          {snapshot.personal.lastWrite
            ? ' · 最近写入 ' +
              new Date(snapshot.personal.lastWrite).toLocaleString()
            : ''}
        </p>
      )}
      {snapshot?.database?.recovered && (
        <p role="status">
          已从 {snapshot.database.recovered.from} 恢复，原数据库保存在 data/
          {snapshot.database.recovered.original}。
        </p>
      )}
      {snapshot?.personal && (
        <p>
          {snapshot.database.supervised ? '服务守护已启用' : '服务独立运行'} ·
          异常重启 {snapshot.database.restarts} 次
        </p>
      )}
      {snapshot?.database && (
        <small>
          数据库版本 {snapshot.database.schema} ·{' '}
          {snapshot.database.issue
            ? '自动备份未完成，请检查空间和目录权限'
            : '最近自动备份 ' + (snapshot.database.name || '待生成')}{' '}
          · 本机最多保留 5 份数据库快照，不含音频文件。
        </small>
      )}
    </div>
  );
}
