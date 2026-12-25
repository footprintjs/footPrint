/** A click on “Copy for your agent”. Without a script, or where a browser has no clipboard, the button is what it is in the page: a link to the same text. */
const COPIED = 'Copied. Paste it to your agent';
/** So long it says so, in milliseconds. */
const SAID = 4000;

for (const share of document.querySelectorAll('.share')) {
  const [link, data, status] = [share.querySelector<HTMLAnchorElement>('.copy')!, share.querySelector('script')!, share.querySelector('[role=status]')!];
  const name = link.querySelector('span')!;
  const label = name.textContent;
  let back: ReturnType<typeof setTimeout> | undefined;
  link.addEventListener('click', async (event) => {
    if (!navigator.clipboard || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    clearTimeout(back);
    try {
      await navigator.clipboard.writeText(JSON.parse(data.textContent!) as string);
      name.textContent = status.textContent = COPIED;
      back = setTimeout(() => { name.textContent = label; status.textContent = ''; }, SAID);
    } catch {
      location.href = link.href;
    }
  });
}
