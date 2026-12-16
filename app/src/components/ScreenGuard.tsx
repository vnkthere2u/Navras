import { Component, type ReactNode } from 'react';
import { useStore } from '../lib/store';

/** If something on a screen can't be shown (an item with an unexpected shape), the rest of the app
 *  keeps working: this card replaces only that screen, and what went wrong is noted in the log. */
export class ScreenGuard extends Component<{ name: string; children: ReactNode }, { failed?: string }> {
  state: { failed?: string } = {};
  static getDerivedStateFromError(e: unknown) { return { failed: String((e as any)?.message ?? e).slice(0, 200) }; }
  componentDidCatch(e: unknown) {
    console.error(`Screen ${this.props.name} failed`, e);
    const st = useStore.getState();
    if (st.phase === 'ready') st.update(d => { d.log.unshift({ at: new Date().toISOString(), text: `${this.props.name} screen couldn’t be shown: ${String((e as any)?.message ?? e).slice(0, 160)}`, kind: 'error' }); d.log = d.log.slice(0, 200); }).catch(() => {});
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="px-5 pt-16">
        <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
          <div className="text-[17px] font-bold">This screen couldn’t be shown</div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#6E675D]">Your data is safe — nothing was changed. One item here has something Navras didn’t expect; it has been noted so it can be fixed.</p>
          <div className="mt-4 flex gap-2">
            <button className="pressable rounded-xl bg-[#191714] px-4 py-2.5 text-[13px] font-bold text-white" onClick={() => this.setState({ failed: undefined })}>Try again</button>
            <button className="pressable rounded-xl bg-[#F1EEE8] px-4 py-2.5 text-[13px] font-bold" onClick={() => { this.setState({ failed: undefined }); useStore.getState().go({ name: 'today' }); }}>Go to Today</button>
          </div>
        </div>
      </div>
    );
  }
}
