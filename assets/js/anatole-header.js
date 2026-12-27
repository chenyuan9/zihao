document.addEventListener('DOMContentLoaded', () => {
  const navbarBurgers = Array.prototype.slice.call(document.querySelectorAll('.navbar-burger'), 0);
  const nav = document.querySelector('nav');
  if (navbarBurgers.length > 0) {
    navbarBurgers.forEach((navbarBurger) => {
      const toggleMenu = () => {
        const opened = navbarBurger.classList.toggle('nav--active');
        navbarBurger.setAttribute('aria-expanded', opened ? 'true' : 'false');
        if (nav) nav.classList.toggle('nav--active', opened);
      };
      navbarBurger.addEventListener('click', toggleMenu);
      navbarBurger.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleMenu();
        }
      });
    });
  }

  let lastScrollY = window.scrollY || 0;
  let downDelta = 0;

  window.addEventListener(
    'scroll',
    () => {
      const currentY = window.scrollY || 0;
      const diff = currentY - lastScrollY;
      lastScrollY = currentY;

      const activeBurger = document.querySelector('.navbar-burger.nav--active');
      const activeNav = document.querySelector('nav.nav--active');
      if (!activeBurger && !activeNav) {
        downDelta = 0;
        return;
      }

      if (diff > 0) {
        downDelta += diff;
        if (downDelta > 16) {
          if (activeBurger) {
            activeBurger.classList.remove('nav--active');
            activeBurger.setAttribute('aria-expanded', 'false');
          }
          if (activeNav) activeNav.classList.remove('nav--active');
          downDelta = 0;
        }
      } else if (diff < 0) {
        downDelta = 0;
      }
    },
    { passive: true },
  );
});
