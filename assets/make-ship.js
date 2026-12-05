// Writes the ship drawing: assets/icon.svg (the launcher icon, white on a black rounded square) and app/ship.svg
// (the ship alone, white, for the app's header and panel).   node assets/make-ship.js
var fs = require('fs'), path = require('path');
function sail(x, y, w, h) {
  var l = x - w / 2, r = x + w / 2, b = h * 0.16, f = function (n) { return Math.round(n * 10) / 10; };
  return 'M' + f(l + 4) + ' ' + f(y) + 'L' + f(r - 4) + ' ' + f(y) + 'Q' + f(r + b * 0.4) + ' ' + f(y + h / 2) + ' ' + f(r) + ' ' + f(y + h) +
    'Q' + f(x) + ' ' + f(y + h + b) + ' ' + f(l) + ' ' + f(y + h) + 'Q' + f(l - b * 0.4) + ' ' + f(y + h / 2) + ' ' + f(l + 4) + ' ' + f(y) + 'Z';
}
function ship(fg, bg) {
  var s = '';
  [[160, 0.86], [256, 1], [352, 0.8]].forEach(function (m) {
    var x = m[0], k = m[1], top = 330 - 210 * k, y = top, hs = [0.22, 0.3, 0.36], ws = [0.62, 0.8, 0.92];
    s += '<rect x="' + (x - 3) + '" y="' + (top - 22) + '" width="6" height="' + (352 - top) + '" fill="' + fg + '"/>';
    for (var i = 0; i < 3; i++) { var h = hs[i] * 190 * k; s += '<path d="' + sail(x, y, ws[i] * 104, h) + '" fill="' + fg + '"/>'; y += h + 9; }
  });
  s += '<path d="M259 98L292 106L259 114Z" fill="' + fg + '"/>';
  s += '<path d="M408 328L470 286" stroke="' + fg + '" stroke-width="6" stroke-linecap="round"/>';
  s += '<path d="M404 170L460 292L410 300Q396 236 404 170Z" fill="' + fg + '"/>';
  s += '<path d="M70 326L430 326Q418 352 396 380Q256 392 112 380Q86 352 70 326Z" fill="' + fg + '"/>';
  s += '<rect x="120" y="342" width="270" height="8" rx="2" fill="' + bg + '"/>';
  for (var i = 0; i < 9; i++) s += '<rect x="' + (136 + i * 28) + '" y="341" width="12" height="10" fill="' + fg + '"/>';
  s += '<path d="M60 420q24 -12 48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0" stroke="' + fg + '" stroke-width="7" fill="none" stroke-linecap="round"/>';
  return s;
}
var ns = 'xmlns="http://www.w3.org/2000/svg"';
fs.writeFileSync(path.join(__dirname, 'icon.svg'), '<svg ' + ns + ' viewBox="0 0 512 512"><rect width="512" height="512" rx="104" fill="#000"/><g transform="translate(0,40)">' + ship('#fff', '#000') + '</g></svg>\n');
// The ship alone: the gun-port strip is cut out of the hull with a mask, so it stays see-through on any background.
var hull = ship('#fff', '#000');
fs.writeFileSync(path.join(__dirname, '..', 'app', 'ship.svg'), '<svg ' + ns + ' viewBox="50 48 430 430"><mask id="m"><rect x="0" y="0" width="512" height="512" fill="#000"/>' + hull + '</mask><rect x="0" y="0" width="512" height="512" fill="#fff" mask="url(#m)"/></svg>\n');
