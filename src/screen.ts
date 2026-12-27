/**
 * The size of the window. Asking the browser for it makes it lay out the page again whenever anything on the page has
 * changed, which is so in every frame of a race. So whatever runs once per frame reads it here.
 */
export const screenNow = { wide: 0, high: 0 };
// The tests have no screen.
if (typeof window !== 'undefined') {
  const read = () => Object.assign(screenNow, { wide: innerWidth, high: innerHeight });
  read();
  addEventListener('resize', read);
  // Some phones say that they were turned while they still give the old size. The page itself has the new one by then.
  new ResizeObserver(read).observe(document.documentElement);
}

/**
 * Sets a number that some things on the page are drawn from, on those things alone. On the whole page the browser would
 * have to work out the style of everything again.
 */
export function dial(name: string, on: string): (to: string) => void {
  const all = [...document.querySelectorAll<HTMLElement>(on)];
  let now = '';
  return (to) => {
    if (to !== now) for (const e of all) e.style.setProperty(name, to);
    now = to;
  };
}
