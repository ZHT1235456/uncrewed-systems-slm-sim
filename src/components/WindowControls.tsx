import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Maximize, Minimize, X } from 'lucide-react';

export function WindowControls() {
  const [native] = useState(() => isTauri() ? getCurrentWindow() : null);
  const [fullscreen, setFullscreen] = useState(Boolean(native));
  const [ready, setReady] = useState(!native);
  const [error, setError] = useState('');

  useEffect(() => {
    if (native) {
      void native.isFullscreen().then(value => { setFullscreen(value); setReady(true); }).catch(() => setError('无法读取窗口状态'));
      return;
    }
    const update = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, [native]);

  async function toggle() {
    setError('');
    try {
      if (native) {
        const next = !(await native.isFullscreen());
        await native.setFullscreen(next);
        setFullscreen(next);
      } else if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { setError('无法切换全屏'); }
  }

  const label = fullscreen ? '退出全屏' : '进入全屏';
  return <div className="window-controls" data-window-ready={ready}><button type="button" className="window-toggle square" aria-label={label} title={label} data-fullscreen={fullscreen} onClick={() => void toggle()}>
    {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
  </button>{native && <button type="button" className="window-close" title="退出软件" aria-label="退出软件"
    onClick={() => void native.close().catch(() => setError('无法关闭窗口'))}><X size={17} /><span>退出</span></button>}
    {error && <span role="alert" className="window-error">{error}</span>}
  </div>;
}
