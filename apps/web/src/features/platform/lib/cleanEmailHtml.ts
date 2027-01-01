/** Never part of an email, and unsafe on a page. */
const NOT_IN_EMAILS = 'script,style,iframe,object,embed,link,meta,base,form,input,button,textarea,select,svg,title';

/** A pasted email with its layout, without anything that could run or load by itself. */
export function cleanEmailHtml(html: string): string {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  body.querySelectorAll(NOT_IN_EMAILS).forEach((el) => el.remove());
  body.querySelectorAll('*').forEach((el) => {
    for (const { name, value } of [...el.attributes]) {
      const address = name === 'href' || name === 'src';
      if (/^(on|srcdoc|contenteditable|id$|class$|data-)/i.test(name) || (address && !/^(https:|mailto:|tel:|#)/i.test(value.trim()))) {
        el.removeAttribute(name);
      }
    }
  });
  return body.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim();
}

/** Nothing to read in it: an empty box still holds a line break. */
export function emptyEmailHtml(html: string): boolean {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  return !(body.textContent ?? '').trim();
}
