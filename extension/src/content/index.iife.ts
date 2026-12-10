// 모든 프레임에 들어가는 content script (격리된 world).
// fill-mcp의 dom 번들을 그대로 써서 window.__clf를 만들고, background가 보낸 호출을 실행한다.
import '../../../fill-mcp/src/dom/index';
import { handleContent, type ContentMsg } from './handlers';

const w = window as unknown as { __clfExt?: boolean; __clfSleep?: (ms: number) => Promise<void> };
if (!w.__clfExt) {
  w.__clfExt = true;
  // 가려진 탭에서는 페이지 타이머가 1초에 한 번으로 늦춰진다: 그때는 background의 타이머로 기다린다 (dom/util.ts의 sleep이 쓴다)
  w.__clfSleep = (ms) =>
    new Promise<void>((resolve) => {
      let done = false;
      const fin = () => {
        if (done) return;
        done = true;
        resolve();
      };
      // 확장이 다시 로드돼 연결이 끊긴 경우에도 멈추지 않게
      setTimeout(fin, ms + 2000);
      try {
        chrome.runtime.sendMessage({ t: 'sleep', ms }).then(fin, () => setTimeout(fin, ms));
      } catch {
        setTimeout(fin, ms);
      }
    });
  chrome.runtime.onMessage.addListener((msg: ContentMsg, _sender, sendResponse) => {
    handleContent(msg).then(
      (result) => sendResponse({ ok: true, result }),
      (e: unknown) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
    );
    return true;
  });
}
