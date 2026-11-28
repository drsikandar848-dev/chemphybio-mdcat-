/* CHEMPHYBIO — visual effects: particle network, scroll bar, reveal, mobile bottom nav */
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function particles() {
  if (reduce) return;
  const c = document.createElement("canvas");
  c.id = "cbFx";
  document.body.prepend(c);
  const ctx = c.getContext("2d");
  let w = 0, h = 0, dots = [], raf = 0, ratio = 1;

  function resize() {
    ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    w = c.width = Math.round(innerWidth * ratio);
    h = c.height = Math.round(innerHeight * ratio);
    c.style.width = innerWidth + "px";
    c.style.height = innerHeight + "px";
    const n = Math.round(Math.min(70, innerWidth / 18));
    dots = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.3 * ratio, vy: (Math.random() - 0.5) * 0.3 * ratio
    }));
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    const link = 140 * ratio;
    for (let i = 0; i < dots.length; i++) {
      const a = dots[i];
      a.x += a.vx; a.y += a.vy;
      if (a.x < 0 || a.x > w) a.vx *= -1;
      if (a.y < 0 || a.y > h) a.vy *= -1;
      ctx.fillStyle = "rgba(82,214,238,.55)";
      ctx.beginPath();
      ctx.arc(a.x, a.y, 1.4 * ratio, 0, 6.283);
      ctx.fill();
      for (let j = i + 1; j < dots.length; j++) {
        const b = dots[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < link) {
          ctx.strokeStyle = `rgba(82,214,238,${(1 - d / link) * 0.18})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    raf = requestAnimationFrame(draw);
  }

  resize();
  addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelAnimationFrame(raf); else draw();
  });
  draw();
}

function scrollBar() {
  const bar = document.createElement("div");
  bar.id = "cbProgress";
  document.body.appendChild(bar);
  const update = () => {
    const el = document.documentElement;
    const max = el.scrollHeight - innerHeight;
    bar.style.width = (max > 0 ? (scrollY / max) * 100 : 0) + "%";
  };
  addEventListener("scroll", update, { passive: true });
  update();
}

function reveal() {
  if (reduce || !("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("cb-in"); io.unobserve(e.target); }
    });
  }, { threshold: 0.06 });
  document.querySelectorAll(".section, .stats-strip").forEach((el) => {
    if (el.classList.contains("cb-reveal")) return;
    el.classList.add("cb-reveal");
    io.observe(el);
  });
}

function bottomNav() {
  const nav = document.createElement("nav");
  nav.className = "cb-bottomnav";
  nav.innerHTML = [
    ["#home", "🏠", "Home"],
    ["#chapterPractice", "📚", "Syllabus"],
    ["#studyHub", "⏱️", "Study Hub"],
    ["#mockTests", "📝", "Tests"],
    ["#studentLogin", "👤", "Me"]
  ].map(([h, i, l]) => `<a href="${h}"><span>${i}</span><small>${l}</small></a>`).join("");
  document.body.appendChild(nav);
}

particles();
scrollBar();
bottomNav();
setTimeout(reveal, 900);
