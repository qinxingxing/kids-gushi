/**
 * 本地可爱儿童简笔 SVG 插画库（100% 离线内置，无外部图片依赖）
 */
(function (global) {
  "use strict";

  var ILLUSTRATIONS = {
    goose: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#EBF6FA"/>' +
      '<path d="M10 68 Q35 60 60 68 T110 68 L110 90 L10 90 Z" fill="#A8D8EA" opacity="0.7"/>' +
      '<ellipse cx="56" cy="58" rx="22" ry="13" fill="#FFFFFF" stroke="#5A7D8C" stroke-width="2"/>' +
      '<path d="M68 53 Q78 36 72 24 Q68 18 62 22 Q58 26 63 32 Q66 42 58 50" fill="#FFFFFF" stroke="#5A7D8C" stroke-width="2" stroke-linecap="round"/>' +
      '<circle cx="67" cy="24" r="2" fill="#2C2C2C"/>' +
      '<path d="M74 23 L83 25 L74 28 Z" fill="#FF8A3D"/>' +
      '<path d="M36 55 Q46 48 58 56" fill="none" stroke="#CBE3ED" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M24 74 Q36 70 48 74 M68 76 Q82 72 96 76" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>',

    moon: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#2E3B55"/>' +
      '<circle cx="82" cy="28" r="16" fill="#FFE082"/>' +
      '<circle cx="88" cy="24" r="14" fill="#2E3B55"/>' +
      '<circle cx="28" cy="22" r="2" fill="#FFF3C4"/>' +
      '<circle cx="48" cy="16" r="1.5" fill="#FFF3C4"/>' +
      '<circle cx="20" cy="40" r="1.5" fill="#FFF3C4"/>' +
      '<circle cx="56" cy="36" r="2" fill="#FFF3C4"/>' +
      '<path d="M0 70 Q35 55 70 68 T120 62 L120 90 L0 90 Z" fill="#465878"/>' +
      '<path d="M18 74 L46 74 M24 68 L40 68" stroke="#9BB0D4" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>',

    spring: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#F2F8EC"/>' +
      '<circle cx="94" cy="22" r="11" fill="#FFD166"/>' +
      '<path d="M12 72 Q45 58 108 66" fill="none" stroke="#8D6E63" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="38" cy="54" r="7" fill="#FFB5C2"/>' +
      '<circle cx="38" cy="54" r="2.5" fill="#FFE082"/>' +
      '<circle cx="64" cy="48" r="6" fill="#FFB5C2"/>' +
      '<circle cx="64" cy="48" r="2" fill="#FFE082"/>' +
      '<ellipse cx="52" cy="60" rx="6" ry="3.5" transform="rotate(-20 52 60)" fill="#81C784"/>' +
      '<ellipse cx="82" cy="58" rx="6" ry="3.5" transform="rotate(15 82 58)" fill="#81C784"/>' +
      '<path d="M46 30 Q50 24 54 30 Q58 24 62 30" fill="none" stroke="#5A6B58" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>',

    wheat: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#FFF7E2"/>' +
      '<circle cx="92" cy="22" r="11" fill="#FFAB40"/>' +
      '<path d="M40 78 Q42 50 38 30" fill="none" stroke="#D49B35" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M60 78 Q62 46 58 24" fill="none" stroke="#D49B35" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M80 78 Q82 52 78 32" fill="none" stroke="#D49B35" stroke-width="3" stroke-linecap="round"/>' +
      '<ellipse cx="34" cy="36" rx="4" ry="7" transform="rotate(-25 34 36)" fill="#F6C453"/>' +
      '<ellipse cx="43" cy="42" rx="4" ry="7" transform="rotate(25 43 42)" fill="#F6C453"/>' +
      '<ellipse cx="54" cy="30" rx="4" ry="7" transform="rotate(-25 54 30)" fill="#F6C453"/>' +
      '<ellipse cx="63" cy="36" rx="4" ry="7" transform="rotate(25 63 36)" fill="#F6C453"/>' +
      '<ellipse cx="74" cy="38" rx="4" ry="7" transform="rotate(-25 74 38)" fill="#F6C453"/>' +
      '<ellipse cx="83" cy="44" rx="4" ry="7" transform="rotate(25 83 44)" fill="#F6C453"/>' +
      '</svg>',

    painting: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#F4EFE6"/>' +
      '<rect x="20" y="14" width="80" height="62" rx="6" fill="#FFFDF9" stroke="#C5A880" stroke-width="3"/>' +
      '<path d="M24 64 L44 38 L58 56 L74 32 L96 64 Z" fill="#8FB996"/>' +
      '<circle cx="80" cy="28" r="6" fill="#FF9E7D"/>' +
      '<path d="M24 68 Q60 60 96 68" fill="none" stroke="#89C2D9" stroke-width="3"/>' +
      '</svg>',

    wind: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#EDF6F9"/>' +
      '<path d="M18 32 Q50 28 72 32 Q84 34 84 26 Q84 18 74 20" fill="none" stroke="#6BA3BE" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M14 48 Q56 46 88 48 Q100 49 100 56 Q100 64 90 62" fill="none" stroke="#83C5BE" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M88 76 Q92 50 100 28" fill="none" stroke="#7CB518" stroke-width="3" stroke-linecap="round"/>' +
      '<ellipse cx="82" cy="40" rx="5" ry="2.5" transform="rotate(-20 82 40)" fill="#FF9F1C"/>' +
      '<ellipse cx="44" cy="60" rx="5" ry="2.5" transform="rotate(15 44 60)" fill="#FFBF69"/>' +
      '</svg>',

    lotus: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#E8F5F2"/>' +
      '<ellipse cx="42" cy="64" rx="22" ry="8" fill="#81C784"/>' +
      '<ellipse cx="80" cy="66" rx="18" ry="7" fill="#66BB6A"/>' +
      '<path d="M52 54 Q60 30 68 54 Z" fill="#FF8FA3"/>' +
      '<path d="M44 54 Q50 36 58 54 Z" fill="#FFB3C1"/>' +
      '<path d="M62 54 Q70 36 76 54 Z" fill="#FFB3C1"/>' +
      '<ellipse cx="32" cy="40" rx="7" ry="4" fill="#FF8A3D"/>' +
      '<path d="M25 40 L19 36 L19 44 Z" fill="#FF8A3D"/>' +
      '</svg>',

    boat: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#EAF4FA"/>' +
      '<path d="M10 66 Q35 60 60 66 T110 66 L110 90 L10 90 Z" fill="#90CAF9" opacity="0.65"/>' +
      '<path d="M28 56 L92 56 L80 68 L40 68 Z" fill="#A17449"/>' +
      '<rect x="52" y="42" width="16" height="14" rx="3" fill="#E6CCB2"/>' +
      '<circle cx="24" cy="28" r="5" fill="#FFB5C2"/>' +
      '<circle cx="34" cy="22" r="4" fill="#FFB5C2"/>' +
      '<circle cx="96" cy="26" r="10" fill="#FFE082"/>' +
      '</svg>',

    pine: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#EEF5EE"/>' +
      '<rect x="56" y="56" width="8" height="22" rx="2" fill="#8D6E63"/>' +
      '<polygon points="60,14 34,44 86,44" fill="#66BB6A"/>' +
      '<polygon points="60,28 28,60 92,60" fill="#4CAF50"/>' +
      '<circle cx="26" cy="26" r="8" fill="#FFFFFF" opacity="0.85"/>' +
      '<circle cx="34" cy="26" r="7" fill="#FFFFFF" opacity="0.85"/>' +
      '</svg>',

    rooster: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#FFF5E6"/>' +
      '<ellipse cx="60" cy="54" rx="22" ry="15" fill="#FFFFFF" stroke="#D9A05B" stroke-width="2"/>' +
      '<circle cx="76" cy="36" r="10" fill="#FFFFFF" stroke="#D9A05B" stroke-width="2"/>' +
      '<path d="M72 26 Q75 18 79 24 Q83 18 85 27" fill="#E63946"/>' +
      '<path d="M85 35 L93 38 L85 41 Z" fill="#FF9F1C"/>' +
      '<circle cx="79" cy="34" r="1.8" fill="#2C2C2C"/>' +
      '<path d="M38 48 Q26 38 28 54 Q30 60 38 56" fill="#E76F51"/>' +
      '<path d="M56 69 L56 78 M65 69 L65 78" stroke="#FF9F1C" stroke-width="2.5" stroke-linecap="round"/>' +
      '</svg>',

    tower: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#FDECE2"/>' +
      '<circle cx="30" cy="30" r="12" fill="#FF8A3D"/>' +
      '<path d="M0 64 Q30 48 60 62 T120 58 L120 90 L0 90 Z" fill="#E6B89C"/>' +
      '<rect x="64" y="34" width="28" height="36" fill="#C97B63"/>' +
      '<polygon points="60,34 78,20 96,34" fill="#9E4739"/>' +
      '<polygon points="62,48 78,38 94,48" fill="#9E4739"/>' +
      '</svg>',

    custom: '<svg viewBox="0 0 120 90" aria-hidden="true">' +
      '<rect width="120" height="90" rx="16" fill="#FBF1E4"/>' +
      '<rect x="26" y="20" width="68" height="50" rx="8" fill="#FFFDF8" stroke="#E0B680" stroke-width="2.5"/>' +
      '<line x1="38" y1="36" x2="82" y2="36" stroke="#D9A05B" stroke-width="3" stroke-linecap="round"/>' +
      '<line x1="38" y1="48" x2="72" y2="48" stroke="#E6C9A2" stroke-width="3" stroke-linecap="round"/>' +
      '<circle cx="88" cy="24" r="9" fill="#FF8A3D"/>' +
      '<path d="M84 24 L92 24 M88 20 L88 28" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>'
  };

  function getSvg(key) {
    return ILLUSTRATIONS[key] || ILLUSTRATIONS.custom;
  }

  global.SvgArt = {
    getSvg: getSvg
  };
})(window);
