import { useLayoutEffect } from 'react';

export function confirmLeave() {
  return window.confirm('이 화면을 나가면 수정한 내용이 저장되지 않을 수 있습니다.\n\n확인: 화면 나가기\n취소: 계속 수정하기');
}

export function useUnsaved(dirty: boolean) {
  useLayoutEffect(() => {
    if (!dirty) return;
    let original = location.href;
    function onHash(event: Event) {
      if (location.href === original) return;
      if (!confirmLeave()) {
        event.stopImmediatePropagation();
        history.replaceState(history.state, '', original);
      } else {
        original = location.href;
      }
    }
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    // The brand normally changes the hash and reloads in the same click.
    function onLink(event: MouseEvent) {
      if (!(event.target instanceof Element) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest('a');
      if (!link || !link.getAttribute('href')?.startsWith('#/')) return;
      if (!link.matches('a.brand')) {
        if (link.href === location.href) return;
        if (confirmLeave()) original = link.href;
        else {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (confirmLeave()) {
        window.removeEventListener('beforeunload', beforeUnload);
        window.removeEventListener('popstate', onHash, true);
        window.removeEventListener('hashchange', onHash, true);
        location.hash = '#/today';
        location.reload();
      }
    }
    window.addEventListener('popstate', onHash, true);
    window.addEventListener('hashchange', onHash, true);
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', onLink, true);
    return () => {
      window.removeEventListener('popstate', onHash, true);
      window.removeEventListener('hashchange', onHash, true);
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', onLink, true);
    };
  }, [dirty]);
}
