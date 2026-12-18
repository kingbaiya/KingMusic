import React, { Suspense } from 'react';
import { metric } from '../../shared/runtime.mjs';
export function onDemand(loader, name) {
  const load = () =>
    React.lazy(async () => ({ default: (await loader())[name] }));
  const initial = load();
  return function View(props) {
    const [Lazy, replace] = React.useState(() => initial);
    return (
      <Boundary retry={() => replace(load)}>
        <Suspense
          fallback={
            <div role="status" className="deferred">
              正在加载…
            </div>
          }
        >
          <Lazy {...props} />
        </Suspense>
      </Boundary>
    );
  };
}
class Boundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    metric('模块加载', 0, '异常');
  }
  render() {
    return this.state.failed ? (
      <div className="deferred" role="alert">
        该模块暂时无法打开。
        <button
          className="soft"
          onClick={() => {
            this.props.retry();
            this.setState({ failed: false });
          }}
        >
          重试模块
        </button>
        <button className="soft" onClick={() => location.reload()}>
          刷新页面
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
