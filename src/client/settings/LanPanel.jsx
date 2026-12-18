import React, { useState, useEffect, useRef } from 'react';
import { Smartphone } from 'lucide-react';
import { request } from '../state/client.mjs';
export function LanPanel({ syncTracks }) {
  const [s, set] = useState(null),
    [busy, lock] = useState(false),
    [err, warn] = useState(''),
    [address, pick] = useState(''),
    [discover, advertise] = useState(false),
    [extra, control] = useState(false),
    [member, access] = useState(false),
    [write, permit] = useState(false);
  const generation = useRef(0);
  async function doIt(op) {
    const n = ++generation.current;
    if (op !== 'status') lock(true);
    try {
      const next = await request('/lan-sync', {
        op,
        address: address || s?.adapters?.[0]?.address,
        code: s?.code,
        write,
        discover,
        extra,
        member,
      });
      if (n === generation.current) {
        set(next);
        warn('');
        if (!next.open) {
          permit(false);
          control(false);
          access(false);
          if (s?.approved && s?.write) {
            const data = await request('/library');
            if (n === generation.current) syncTracks(data.tracks);
          }
        }
      }
    } catch (e) {
      if (n === generation.current) warn(e.message);
    } finally {
      if (n === generation.current) lock(false);
    }
  }
  useEffect(() => {
    doIt('status');
  }, []);
  useEffect(() => {
    if (!s?.open || busy) return;
    const t = setTimeout(() => doIt('status'), 1600);
    return () => clearTimeout(t);
  }, [s, busy, err]);
  return (
    <div
      style={{
        borderTop: '1px solid #839aa633',
        paddingTop: 16,
        marginTop: 18,
      }}
    >
      <h4 style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Smartphone size={18} />
        局域网曲库同步
      </h4>
      {!s?.open ? (
        <>
          <p>
            同一可信网络内，向手机传歌或双向补齐。电脑确认配对后才可读取歌曲，不同步删除。
          </p>
          <div className="kmTools">
            {s?.adapters?.length ? (
              <select
                aria-label="传歌网卡"
                style={{ maxWidth: '100%' }}
                value={address || s.adapters[0]?.address}
                onChange={(e) => pick(e.target.value)}
              >
                {s.adapters.map((a) => (
                  <option value={a.address} key={a.address}>
                    {a.name} · {a.address}
                  </option>
                ))}
              </select>
            ) : s ? (
              <small>请连接有私网地址的 Wi-Fi 或有线网络</small>
            ) : null}
            <label>
              <input
                type="checkbox"
                checked={discover}
                onChange={(e) => advertise(e.target.checked)}
              />
              允许同网手机发现电脑
            </label>
            <button
              className="soft"
              disabled={busy || !s?.adapters?.length}
              onClick={() => doIt('start')}
            >
              {busy ? '准备中…' : '开启同步'}
            </button>
            <button
              className="soft"
              disabled={busy}
              onClick={() => {
                pick('');
                doIt('status');
              }}
            >
              刷新网卡
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            在安卓端点「电脑传歌」，输入{' '}
            <strong style={{ color: 'var(--mint)', fontSize: 19 }}>
              {s.address}
            </strong>
          </p>
          {!s.peer ? (
            <p>等待手机配对 · 3 分钟未确认自动关闭</p>
          ) : !s.approved ? (
            <>
              <p>来自 {s.peer}，请核对手机显示的配对码</p>
              <strong
                style={{ letterSpacing: 3, fontSize: 22, color: 'var(--mint)' }}
              >
                {s.code}
              </strong>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={write}
                  onChange={(e) => permit(e.target.checked)}
                />
                允许手机上传到电脑，双向补齐
              </label>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={extra}
                  onChange={(e) => {
                    control(e.target.checked);
                    access(false);
                  }}
                />
                本次允许遥控、社区线路与同步收藏、歌单、最近播放
                {!write ? '（电脑资料只读）' : ''}
              </label>
              {extra && (
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={member}
                    onChange={(e) => access(e.target.checked)}
                  />
                  允许读取网易云每日推荐并在电脑播放
                </label>
              )}
              <p>
                仅接收歌曲和随附歌词，保存到曲库的「手机同步」目录。配对码不一致请停止。
              </p>
              <button
                className="soft"
                disabled={busy}
                onClick={() => doIt('approve')}
              >
                配对码一致，允许连接
              </button>
            </>
          ) : (
            <>
              <p>
                {s.peer} · {s.extra ? '已授权遥控 · ' : ''}
                {s.member ? '网易云推荐 · ' : ''}
                {s.write ? '双向补齐' : '仅电脑到手机'} ·{' '}
                {s.reading ? '正在比对' : '可传输'} {s.done} 首{' '}
                {s.skipped ? '· 已跳过 ' + s.skipped + ' 首' : ''}
              </p>
              <p>
                已发送 {s.sent} 首 · 已接收 {s.received} 首。10 分钟空闲或 2
                小时后关闭。断开时此页会更新曲库。
              </p>
            </>
          )}
          <button className="soft" disabled={busy} onClick={() => doIt('stop')}>
            停止同步
          </button>
        </>
      )}
      {err && <p role="alert">{err}</p>}
    </div>
  );
}
