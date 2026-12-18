import React, { useState, useEffect } from 'react';
import {
  Archive,
  History,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  HardDrive,
  RotateCcw,
} from 'lucide-react';
const when = (ts) => new Date(ts).toLocaleString('zh-CN', { hour12: false });
const size = (n) =>
  n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
function Summary({ info }) {
  return (
    <small>
      {info.tracks} 首歌曲 · {info.lists} 个歌单 · {info.likes} 首喜欢 ·{' '}
      {info.history} 条最近播放
    </small>
  );
}
export function BackupPanel({ request, restored, lock }) {
  const [data, show] = useState(null),
    [plan, preview] = useState(null);
  const [busy, spin] = useState('读取本地备份…'),
    [error, warn] = useState(''),
    [notice, say] = useState('');
  const api = (body) => request('/backups', body);
  useEffect(() => {
    let active = true;
    api({ op: 'list' })
      .then((v) => {
        if (active) show(v);
      })
      .catch((e) => {
        if (active) warn(e.message);
      })
      .finally(() => {
        if (active) spin('');
      });
    return () => {
      active = false;
    };
  }, []);
  async function act(op, info) {
    if (busy) return;
    spin(
      {
        create: '正在备份并校验…',
        preview: '正在核对文件和曲库…',
        restore: '正在备份当前状态并恢复…',
        list: '读取本地备份…',
      }[op],
    );
    lock(true);
    warn('');
    say('');
    try {
      const result = await api({ op, id: info?.id, token: plan?.token });
      if (op === 'preview') preview(result);
      else if (op === 'restore') {
        restored(result.library);
        preview(null);
        show((old) => ({ ...old, items: [result.safety, ...old.items] }));
        say(
          '已恢复 ' +
            result.matched +
            ' 首歌曲的信息，恢复前的状态已自动备份。' +
            (result.missing
              ? '未找到 ' + result.missing + ' 首原音频，已跳过。'
              : ''),
        );
      } else {
        show(result);
        if (op === 'create') say('备份完成，已校验曲库数据和关联文件。');
      }
    } catch (e) {
      warn(e.message);
      if (op === 'restore') preview(null);
    } finally {
      spin('');
      lock(false);
    }
  }
  return (
    <div className="backupBody">
      {busy && (
        <div role="status" className="orgBusy">
          {busy}
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {notice && (
        <div role="status" className="orgNotice">
          {notice}
        </div>
      )}
      {!plan ? (
        <>
          <div className="backupIntro">
            <div>
              <strong>
                <Archive size={18} />
                本地备份
              </strong>
              <small>
                保存歌单、喜欢、最近播放、歌曲信息、歌词、翻译和封面。音频原件请单独保管。
              </small>
            </div>
            <button
              className="primary"
              disabled={!!busy}
              onClick={() => act('create')}
            >
              立即备份
            </button>
          </div>
          {data && (
            <div className="backupPath">
              <HardDrive size={15} />
              {data.folder}
            </div>
          )}
          <div className="backupHeading">
            <strong>备份记录 {data?.items.length || 0}</strong>
            <button
              className="orgBack"
              disabled={!!busy}
              onClick={() => act('list')}
            >
              刷新记录
            </button>
          </div>
          <div className="backupList">
            {data && !data.items.length && (
              <div className="orgAuditEmpty">
                还没有备份，点击「立即备份」保存当前曲库。
              </div>
            )}
            {data?.items.map((item) => (
              <div key={item.id}>
                <div>
                  <strong>
                    <History size={15} />
                    {when(item.created)}
                    <em>
                      {item.broken
                        ? '文件异常'
                        : item.auto
                          ? '恢复前自动备份'
                          : '手动备份'}
                    </em>
                  </strong>
                  {!item.broken && (
                    <>
                      <Summary info={item} />
                      <small>
                        {size(item.bytes)} · {item.lyrics} 份歌词文件 ·{' '}
                        {item.covers} 张封面文件
                      </small>
                    </>
                  )}
                </div>
                <button
                  className="soft"
                  disabled={!!busy || item.broken}
                  onClick={() => act('preview', item)}
                >
                  恢复预览
                  <ChevronRight size={14} />
                </button>
              </div>
            ))}
          </div>
          <small className="backupNote">
            仅保存在这台电脑。防止硬盘故障，可将整个备份目录和音乐文件夹另存到其他硬盘。
          </small>
        </>
      ) : (
        <>
          <button
            className="orgBack"
            disabled={!!busy}
            onClick={() => preview(null)}
          >
            <ChevronLeft size={16} />
            返回备份记录
          </button>
          <div className="backupIntro">
            <div>
              <strong>
                <ShieldCheck size={18} />
                校验通过 · {when(plan.info.created)}
              </strong>
              <Summary info={plan.info} />
            </div>
          </div>
          <div className="backupDiff">
            <strong>恢复范围</strong>
            <small>当前</small>
            <small>备份</small>
            {[
              ['lists', '歌单'],
              ['likes', '我喜欢的'],
              ['history', '最近播放'],
            ].map(([k, name]) => (
              <React.Fragment key={k}>
                <span>{name}</span>
                <span>{plan.current[k]}</span>
                <b>{plan.info[k]}</b>
              </React.Fragment>
            ))}
          </div>
          <p>
            将用备份替换歌单、喜欢、最近播放和歌词偏移。匹配到 {plan.matched}{' '}
            首，其中 {plan.changed} 首的歌名、歌手或专辑有变化，重新入库{' '}
            {plan.reindexed} 首。保留后来导入的歌曲。
          </p>
          <div className="backupWarning">
            将恢复对应的歌词和封面缓存，补回 {plan.missingFiles}{' '}
            个缺失文件，替换 {plan.replacedFiles} 个内容不同的文件。
            {!!plan.missing && (
              <div>
                未找到 {plan.missing} 首原音频，将跳过对应的歌曲信息和文件。
              </div>
            )}
          </div>
          <small className="backupNote">
            恢复前自动备份当前状态。不会修改音频文件名、内嵌标签或联网偏好。预览
            5 分钟内有效。
          </small>
          <div className="orgFoot">
            <button
              className="soft"
              disabled={!!busy}
              onClick={() => preview(null)}
            >
              取消
            </button>
            <button
              className="primary"
              disabled={!!busy}
              onClick={() => act('restore')}
            >
              <RotateCcw size={16} />
              确认恢复
            </button>
          </div>
        </>
      )}
    </div>
  );
}
