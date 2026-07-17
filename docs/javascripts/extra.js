document$.subscribe(function () {
  // Mild entrance for hero + cards after Material page swap
  const hero = document.querySelector(".sx-hero");
  if (hero) {
    hero.style.opacity = "0";
    hero.style.transform = "translateY(8px)";
    requestAnimationFrame(() => {
      hero.style.transition = "opacity 0.45s ease, transform 0.45s ease";
      hero.style.opacity = "1";
      hero.style.transform = "translateY(0)";
    });
  }
});
