(function () {
  const sky = document.getElementById('sky');
  for (let i = 0; i < 9; i++) {
    const c = document.createElement('div');
    c.className = 'cloud';
    const s = 0.6 + Math.random() * 1.1;
    c.style.top = Math.round(Math.random() * 80) + '%';
    c.style.scale = String(s);
    c.style.animationDuration = 60 + Math.random() * 80 + 's';
    c.style.animationDelay = -Math.random() * 120 + 's';
    sky.append(c);
  }
})();
