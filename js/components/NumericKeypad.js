const backspaceSvg = `<svg aria-hidden="true" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"></path><line x1="18" y1="9" x2="12" y2="15"></line><line x1="12" y1="9" x2="18" y2="15"></line></svg>`;

// Teclado Órbita (css/finanzas.css, .o-numpad). Los llamadores aún pasan
// `orbita: true`; ya no se lee.
const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'];
export function renderNumericKeypad() {
  return `
    <div class="o-numpad">
      ${TECLAS.map(v => `<button type="button" class="numpad-btn o-numpad-btn" data-val="${v}">${v}</button>`).join('')}
      <button type="button" class="numpad-btn o-numpad-btn" data-val="del" aria-label="Borrar">${backspaceSvg}</button>
    </div>`;
}

export function initNumericKeypad(containerElement, onKeyPress, onBackspace, onLongBackspace) {
  const vibrate = () => { if(navigator.vibrate) navigator.vibrate(10); };
  
  containerElement.querySelectorAll('.numpad-btn').forEach(btn => {
    let pressTimer;
    let didLongPress = false;

    btn.addEventListener('pointerdown', (e) => {
      vibrate();
      didLongPress = false;
      if (btn.getAttribute('data-val') === 'del') {
        pressTimer = setTimeout(() => {
          if (onLongBackspace) onLongBackspace();
          vibrate();
          didLongPress = true;
        }, 600);
      }
    });
    btn.addEventListener('pointerup', () => clearTimeout(pressTimer));
    btn.addEventListener('pointerleave', () => clearTimeout(pressTimer));

    btn.addEventListener('click', (e) => {
      if (didLongPress) return;
      const val = e.currentTarget.getAttribute('data-val');
      if (val === 'del') {
        if (onBackspace) onBackspace();
      } else {
        if (onKeyPress) onKeyPress(val);
      }
    });
  });
}