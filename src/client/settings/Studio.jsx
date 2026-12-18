import React, { useState } from 'react';
import { onDemand } from '../ui/AsyncView.jsx';
import { Rescue } from './Rescue.jsx';
const pages = {
  音源修复: Rescue,
  逐字匹配: onDemand(() => import('../lyrics/BatchLyrics.jsx'), 'BatchLyrics'),
  界面布局: onDemand(() => import('./PlusPanel.jsx'), 'Layout'),
  听歌报告: onDemand(() => import('../analytics/Report.jsx'), 'Report'),
  音乐发现: onDemand(() => import('../discovery/Market.jsx'), 'Market'),
  专业音效: onDemand(() => import('../player/AudioLab.jsx'), 'AudioLab'),
};
export function Studio(props) {
  const [tab, choose] = useState(props.tab || '音源修复');
  const Page = pages[tab] || Rescue;
  return (
    <div className="kmPlus">
      <div className="plusHero">
        <small>KINGMUSIC　/　STUDIO</small>
        <h1>音乐工具</h1>
        <div className="plusTabs">
          {Object.keys(pages).map((k) => (
            <button aria-pressed={tab === k} key={k} onClick={() => choose(k)}>
              {k}
            </button>
          ))}
        </div>
      </div>
      <Page {...props} />
    </div>
  );
}
