import { highlight } from '../source.js';
import { icon } from './icons.js';
import { installCommand } from './versions.js';

function copyButton(value: string) {
  const button = document.createElement('button');
  button.className = 'copy';
  button.ariaLabel = 'Copy code';
  button.title = 'Copy code';
  button.innerHTML = icon('copy');
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(value);
      button.innerHTML = icon('check') + 'Copied';
    } catch {
      button.textContent = 'Select and copy manually';
    }
    button.ariaLabel = button.textContent;
    window.setTimeout(() => {
      button.innerHTML = icon('copy');
      button.ariaLabel = 'Copy code';
    }, 1800);
  };
  return button;
}

const labels: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'React · TSX',
  js: 'JavaScript',
  html: 'HTML',
  sh: 'Terminal',
};
export function formatBlock(pre: HTMLElement) {
  const code = pre.querySelector('code')!;
  const text = code.textContent!.trimEnd();
  const lang = code.className.slice('language-'.length);
  const box = document.createElement('div');
  box.className = 'snippet';
  const header = document.createElement('div');
  header.className = 'tools';
  pre.replaceWith(box);
  box.append(header, pre);
  const install = installCommand.exec(text);
  if (lang === 'sh' && install) {
    const commands = { npm: 'npm install', pnpm: 'pnpm add', yarn: 'yarn add', bun: 'bun add' };
    for (const [name, cmd] of Object.entries(commands)) {
      const tab = document.createElement('button');
      tab.textContent = name;
      header.append(tab);
      tab.onclick = () => {
        for (const item of header.querySelectorAll('button'))
          item.ariaPressed = String(item === tab);
        code.textContent = cmd + ' ' + install[1];
        header.querySelector('.copy')?.remove();
        header.append(copyButton(code.textContent));
      };
    }
    header.querySelector('button')!.click();
  } else {
    header.append(labels[lang] ?? lang, copyButton(text));
    highlight(code, text);
  }
  pre.tabIndex = 0;
}
