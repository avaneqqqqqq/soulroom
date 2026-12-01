/*
 * soulroom · фоновые кадры
 *
 * Набор атмосферных фотографий в одном визуальном языке: вечерний свет,
 * глубокая зелень, туман, дождь, лампы. Реальные фотографии (CC0), приведены
 * к одному грейду (глубокий тил-зелёный в тенях, тёплые света, плёночное
 * зерно, лёгкая виньетка) и кадрированы под интерфейс.
 *
 * hero  — широкие 1920×900 для баннера главного экрана (текст ложится слева,
 *         поэтому левая часть кадра спокойная);
 * rooms — квадратные 800×800 для обложек «комнат» настроения.
 *
 * Манифест читают dist/home-discovery.js (фон баннера) и dist/app.js
 * (обложки комнат). Если файла нет — приложение берёт прежние forest.jpg и
 * room-0..3.jpg, поэтому модуль необязательный.
 *
 * Происхождение и лицензия — dist/bg/CREDITS.md.
 */
window.soulBackgrounds = {
  hero: [
    { file: 'bg/hero-01.jpg', tone: 'pine-fog', title: 'Сосны в тумане' },
    { file: 'bg/hero-02.jpg', tone: 'forest-clouds', title: 'Лес в облаках' },
    { file: 'bg/hero-03.jpg', tone: 'dark-ridge', title: 'Хребет в тумане' },
    { file: 'bg/hero-04.jpg', tone: 'night-city', title: 'Ночной город' },
    { file: 'bg/hero-05.jpg', tone: 'rain-glass', title: 'Дождь на стекле' },
    { file: 'bg/hero-06.jpg', tone: 'snow-pines', title: 'Снег и сосны' },
    { file: 'bg/hero-07.jpg', tone: 'warm-lamps', title: 'Тёплые лампы' },
    { file: 'bg/hero-08.jpg', tone: 'forest-river', title: 'Река в лесу' },
    { file: 'bg/hero-09.jpg', tone: 'moss-stones', title: 'Мшистые камни' },
  ],
  rooms: [
    { file: 'bg/room-01.jpg', name: 'Сосны в тумане', tone: 'pine-fog' },
    { file: 'bg/room-02.jpg', name: 'Лес в облаках', tone: 'forest-clouds' },
    { file: 'bg/room-03.jpg', name: 'Ночной город', tone: 'night-city' },
    { file: 'bg/room-04.jpg', name: 'Дождь на стекле', tone: 'rain-glass' },
    { file: 'bg/room-05.jpg', name: 'Снег и сосны', tone: 'snow-pines' },
    { file: 'bg/room-06.jpg', name: 'Тёплые лампы', tone: 'warm-lamps' },
    { file: 'bg/room-07.jpg', name: 'Река в лесу', tone: 'forest-river' },
    { file: 'bg/room-08.jpg', name: 'Мшистые камни', tone: 'moss-stones' },
  ],
};
