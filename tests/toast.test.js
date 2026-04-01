/**
 * @jest-environment jsdom
 */

const Toast = require('../public/js/components/toast');

describe('Toast Component Suite', () => {
  
  beforeEach(() => {
    // Limpar o corpo do documento e resetar o singleton
    document.body.innerHTML = '';
    if (Toast.container && Toast.container.parentNode) {
      Toast.container.parentNode.removeChild(Toast.container);
    }
    Toast.container = null;
    Toast.initialized = false;
    jest.useFakeTimers();
  });

  test('should create container on first toast', () => {
    Toast.info('Test');
    expect(document.getElementById('toast-container')).not.toBeNull();
  });

  test('should inject the message safely (XSS protection)', () => {
    const malicious = '<script>alert("xss")</script>';
    Toast.success(malicious);
    const toastMessage = document.querySelector('.toast-message');
    expect(toastMessage.innerHTML).not.toContain('<script>');
    expect(toastMessage.textContent).toBe(malicious);
  });

  test('should apply correct CSS classes for types', () => {
    Toast.error('Fail');
    const toast = document.querySelector('.toast-item');
    expect(toast.classList.contains('toast-error')).toBe(true);
  });

  test('should remove toast after duration', () => {
    Toast.info('Wait', 3000);
    const toast = document.querySelector('.toast-item');
    expect(toast).not.toBeNull();

    // Avance o tempo até o hide ser chamado
    jest.advanceTimersByTime(3000);
    
    // O toast agora deve ter a classe hiding
    expect(toast.classList.contains('hiding')).toBe(true);
    
    // Avance mais 500ms para a animação de saída terminar
    jest.advanceTimersByTime(500);
    
    expect(document.querySelector('.toast-item')).toBeNull();
  });

  test('should close toast on click', () => {
    Toast.info('Click me');
    const toast = document.querySelector('.toast-item');
    toast.click();
    
    expect(toast.classList.contains('hiding')).toBe(true);
  });

  test('should correctly handle multiple toasts in order', () => {
    Toast.info('First');
    Toast.success('Second');
    const toasts = document.querySelectorAll('.toast-item');
    expect(toasts.length).toBe(2);
    expect(toasts[0].textContent).toContain('First');
    expect(toasts[1].textContent).toContain('Second');
  });
});
