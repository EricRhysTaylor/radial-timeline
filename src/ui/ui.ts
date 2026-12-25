import { setAccessibleLabel } from '../utils/domTooltip';
import { ColorComponent } from 'obsidian';
import { ERT_CLASSES, ERT_CLASS_SET } from './classes';

type ColorSwatchOpts = {
  value?: string;
  onChange?: (value: string) => void;
  ariaLabel?: string;
  /** Optional plugin reference for proper event lifecycle management via registerDomEvent */
  plugin?: { registerDomEvent: <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, callback: (ev: HTMLElementEventMap[K]) => void) => void };
};

export type ColorSwatchHandle = {
  picker: ColorComponent;
  swatchEl: HTMLButtonElement;
  setValue: (value: string) => void;
  setDisabled: (disabled: boolean) => void;
};

const __ERT_DEV__ = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';

const warnUnknownErtClasses = (clsTokens: (string | null | undefined)[], el: HTMLElement) => {
  if (!__ERT_DEV__) return;
  clsTokens
    .flatMap(token => (token ? token.split(/\s+/) : []))
    .filter(Boolean)
    .forEach(token => {
      if (token.startsWith('ert-') && !ERT_CLASS_SET.has(token)) {
        console.warn('[ERT] Unknown class', token, el);
      }
    });
};

export function colorSwatch(slot: HTMLElement, opts: ColorSwatchOpts = {}): ColorSwatchHandle {
  // Add container class for position: relative (needed for the absolutely positioned hidden input)
  slot.classList.add(ERT_CLASSES.SWATCH_CONTAINER);

  const colorComponent = new ColorComponent(slot);
  if (opts.value !== undefined) colorComponent.setValue(opts.value);

  const inputEl = slot.querySelector<HTMLInputElement>('input[type="color"]:last-of-type');
  if (inputEl) {
    inputEl.classList.add(ERT_CLASSES.COLOR_INPUT_HIDDEN);
    warnUnknownErtClasses([ERT_CLASSES.COLOR_INPUT_HIDDEN], inputEl);
  }

  const swatchEl = slot.createEl('button', { cls: ERT_CLASSES.SWATCH });
  warnUnknownErtClasses([ERT_CLASSES.SWATCH], swatchEl);
  swatchEl.type = 'button';
  if (opts.ariaLabel) setAccessibleLabel(swatchEl, opts.ariaLabel);

  let isSetting = false;
  const applyColor = (value?: string) => {
    if (!value) return;
    swatchEl.style.setProperty('--ert-swatch-color', value);
  };

  applyColor(opts.value);

  // Use plugin.registerDomEvent if available for proper lifecycle management
  const clickHandler = () => { inputEl?.click(); };
  if (opts.plugin) {
    opts.plugin.registerDomEvent(swatchEl, 'click', clickHandler);
  } else {
    // SAFE: Fallback for contexts without plugin reference; caller is responsible for cleanup
    swatchEl.addEventListener('click', clickHandler);
  }

  colorComponent.onChange((value) => {
    if (isSetting) return;
    applyColor(value);
    opts.onChange?.(value);
  });

  const setValue = (value: string) => {
    isSetting = true;
    colorComponent.setValue(value);
    applyColor(value);
    isSetting = false;
  };

  const setDisabled = (disabled: boolean) => {
    colorComponent.setDisabled(disabled);
    swatchEl.toggleAttribute('disabled', disabled);
  };

  return {
    picker: colorComponent,
    swatchEl,
    setValue,
    setDisabled
  };
}
