import { canonicalCombo, getTargetPlatform } from './platform.js';
// Подсказки горячих клавиш: зажал модификатор — подсвечиваются клавиши, у которых есть действие.

export const HOTKEY_SETS = {
  macos: {
    name: 'macOS', os: 'macos', match: [],
    combos: {
      Win: { A:'Выделить всё', C:'Копировать', V:'Вставить', X:'Вырезать', Z:'Отменить', S:'Сохранить', F:'Найти', O:'Открыть', N:'Новое окно', P:'Печать', W:'Закрыть окно', Q:'Выйти', H:'Скрыть', M:'Свернуть', T:'Новая вкладка', SPACE:'Spotlight', TAB:'Переключить приложение', GRAVE:'Переключить окно', COMMA:'Настройки' },
      'Win+Shift': { Z:'Повторить', S:'Сохранить как (если поддерживается)', N:'Новая папка (Finder)', G:'Перейти к папке (Finder)', N3:'Снимок экрана', N4:'Снимок области', N5:'Панель снимков', T:'Вернуть закрытую вкладку' },
      'Win+Alt': { ESC:'Принудительное завершение' }, 'Ctrl+Win': { Q:'Заблокировать экран' },
      Ctrl: { UP:'Mission Control', DOWN:'Окна приложения' }, Alt: { LEFT:'На слово влево', RIGHT:'На слово вправо', BSPC:'Удалить слово' }
    }
  },
  'vscode-mac': {
    name:'VS Code · macOS', os:'macos', match:['visual studio code','code'],
    combos:{ Win:{P:'Открыть файл',B:'Боковая панель',FSLH:'Комментарий',D:'Следующее совпадение',F:'Найти',S:'Сохранить',W:'Закрыть вкладку',Z:'Отменить'}, 'Win+Shift':{P:'Палитра команд',F:'Поиск по проекту',E:'Проводник',K:'Удалить строку'}, Ctrl:{GRAVE:'Терминал',G:'Перейти к строке'}, Alt:{UP:'Строку вверх',DOWN:'Строку вниз'}, 'Shift+Alt':{F:'Форматировать документ'} }
  },
  windows: {
    os:'windows',
    name: 'Windows',
    match: [],
    combos: {
      Ctrl: { A: 'Выделить всё', C: 'Копировать', V: 'Вставить', X: 'Вырезать', Z: 'Отменить', Y: 'Повторить', S: 'Сохранить', O: 'Открыть', N: 'Создать', P: 'Печать', F: 'Найти', W: 'Закрыть вкладку', T: 'Новая вкладка', R: 'Обновить' },
      'Ctrl+Shift': { ESC: 'Диспетчер задач', T: 'Вернуть закрытую вкладку', N: 'Новая папка / окно инкогнито' },
      Win: { D: 'Рабочий стол', E: 'Проводник', L: 'Заблокировать', R: 'Выполнить', V: 'История буфера обмена', I: 'Параметры', TAB: 'Представление задач', DOT: 'Эмодзи' },
      'Win+Shift': { S: 'Скриншот области' },
      Alt: { TAB: 'Переключить окно', F4: 'Закрыть окно' },
    },
  },
  vscode: {
    os:'windows',
    name: 'VS Code',
    match: ['code'],
    combos: {
      Ctrl: { P: 'Быстро открыть файл', B: 'Боковая панель', FSLH: 'Закомментировать', D: 'Следующее совпадение', G: 'Перейти к строке', F: 'Найти', H: 'Заменить', GRAVE: 'Терминал', S: 'Сохранить', W: 'Закрыть вкладку', Z: 'Отменить', SPACE: 'Подсказки', TAB: 'Переключить вкладку' },
      'Ctrl+Shift': { P: 'Палитра команд', F: 'Поиск по проекту', E: 'Проводник', K: 'Удалить строку', GRAVE: 'Новый терминал' },
      Alt: { UP: 'Строку вверх', DOWN: 'Строку вниз' },
      'Shift+Alt': { F: 'Форматировать документ', DOWN: 'Копировать строку вниз', UP: 'Копировать строку вверх' },
    },
  },
  kompas: {
    os:'windows',
    name: 'КОМПАС-3D',
    match: ['kompas', 'kstudy'],
    note: 'Пока только общие сочетания Windows — дополните своими сочетаниями КОМПАСа в редакторе наборов.',
    combos: {
      Ctrl: { N: 'Создать', O: 'Открыть', S: 'Сохранить', P: 'Печать', Z: 'Отменить', Y: 'Повторить', C: 'Копировать', V: 'Вставить', X: 'Вырезать', A: 'Выделить всё' },
    },
  },
};

const MOD_OF = {
  LCTRL: 'Ctrl', RCTRL: 'Ctrl', LEFT_CONTROL: 'Ctrl', RIGHT_CONTROL: 'Ctrl',
  LSHFT: 'Shift', RSHFT: 'Shift', LSHIFT: 'Shift', RSHIFT: 'Shift', LEFT_SHIFT: 'Shift', RIGHT_SHIFT: 'Shift',
  LALT: 'Alt', RALT: 'Alt', LEFT_ALT: 'Alt', RIGHT_ALT: 'Alt',
  LGUI: 'Win', RGUI: 'Win', LWIN: 'Win', RWIN: 'Win', LEFT_GUI: 'Win', RIGHT_GUI: 'Win',
};
const ORDER = ['Ctrl', 'Win', 'Shift', 'Alt'];

/** Модификаторы, зажатые сейчас, в каноническом виде: «Ctrl+Shift» */
export function heldCombo(pressed, layer0) {
  const mods = new Set();
  for (const pos of pressed) {
    const b = layer0[pos] || '';
    const m = /^&kp (\w+)$/.exec(b);
    if (m && MOD_OF[m[1]]) mods.add(MOD_OF[m[1]]);
  }
  return ORDER.filter((m) => mods.has(m)).join('+');
}

export function isModifierBinding(b) {
  const m = /^&kp (\w+)$/.exec(b || '');
  return !!(m && MOD_OF[m[1]]);
}

export function allSets(custom) {
  return Object.fromEntries(Object.entries({...HOTKEY_SETS,...(custom||{})}).map(([id,s])=>[id,{...s,combos:Object.entries(s.combos||{}).reduce((out,[k,v])=>{const key=canonicalCombo(k);if(key)out[key]={...out[key],...v};return out;},{})}]));
}

/** Набор по имени процесса активного окна */
export function setForProcess(sets, proc, os=getTargetPlatform()) {
  const p = (proc || '').toLowerCase();
  for (const [id, s] of Object.entries(sets)) {
    if ((!s.os||s.os===os) && (s.match || []).some((m) => p.startsWith(m.toLowerCase()))) return id;
  }
  return os==='macos'?'macos':'windows';
}
