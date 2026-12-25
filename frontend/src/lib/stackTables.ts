import { useEffect } from 'react';

/**
 * On a phone, admin tables turn into stacked cards, and each value needs its column name beside it.
 * Rather than repeating labels in every table, copy each header's text onto the cells beneath it.
 */
export function labelTables(root: ParentNode = document): void {
  root.querySelectorAll<HTMLTableElement>('table.t').forEach((table) => {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '');
    table.querySelectorAll('tbody tr').forEach((tr) => {
      [...tr.children].forEach((td, i) => {
        const label = heads[i];
        if (label && td.getAttribute('data-label') !== label) td.setAttribute('data-label', label);
      });
    });
  });
}

export function useLabelledTables(): void {
  useEffect(() => {
    let queued = false;
    const run = () => {
      queued = false;
      labelTables();
    };
    run();
    // Tables render after data loads, so watch for new rows.
    const observer = new MutationObserver(() => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(run);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
}
