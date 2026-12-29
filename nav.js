// Lógica da navegação, sem tela nem rede (testada em testes.js)
(function (raiz) {
  const RAD = Math.PI / 180;
  const limita = (v, a, b) => Math.min(b, Math.max(a, v));
  function metros(a, b) {
    const h = Math.sin((b[0] - a[0]) * RAD / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(h));
  }
  const rumo = (a, b) => (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * RAD), b[0] - a[0]) / RAD + 360) % 360;
  function texto(m) {
    if (m >= 950) return (Math.round(m / 100) / 10).toString().replace('.', ',') + ' km';
    const p = m >= 100 ? 50 : 10;
    return Math.max(10, Math.round(m / p) * p) + ' m';
  }
  // de 10 em 10 metros, para o painel ao vivo
  const fino = m => m >= 950 ? texto(m) : Math.max(10, Math.round(m / 10) * 10) + ' m';
  const ANG = { left: -90, right: 90, 'slight left': -45, 'slight right': 45, 'sharp left': -135, 'sharp right': 135, straight: 0, uturn: 180 };
  const ACAO = { left: 'vire à esquerda', right: 'vire à direita', 'slight left': 'mantenha à esquerda', 'slight right': 'mantenha à direita', 'sharp left': 'vire forte à esquerda', 'sharp right': 'vire forte à direita', straight: 'siga em frente', uturn: 'faça o retorno' };
  const curto = r => r.replace(/^Avenida /, 'Av. ').replace(/^Rua /, 'R. ').replace(/^Rodovia /, 'Rod. ');

  // resposta do OSRM -> rota pronta para navegar
  function monta(json, destino) {
    const r = json.routes[0], pts = r.geometry.coordinates.map(c => [c[1], c[0]]);
    const ac = [0];
    for (let i = 1; i < pts.length; i++) ac.push(ac[i - 1] + metros(pts[i - 1], pts[i]));
    const total = r.distance, esc = ac[ac.length - 1] > 0 ? total / ac[ac.length - 1] : 1;
    for (let i = 0; i < ac.length; i++) ac[i] *= esc;
    const manobras = []; let m = 0;
    const passos = r.legs.flatMap(l => l.steps);
    for (const [j, s] of passos.entries()) {
      const t = s.maneuver.type, mod = s.maneuver.modifier || 'straight';
      const rot = /^(roundabout|rotary)$/.test(t);
      const segue = /^(depart|arrive|new name|merge|exit roundabout|exit rotary|notification)$/.test(t) || (mod === 'straight' && !rot);
      if (!segue) {
        const seg = passos[j + 1] || {}, rua = curto(s.name || s.ref || (/ramp|fork/.test(t) && !s.destinations && (seg.name || seg.ref)) || (s.destinations ? 'sentido ' + s.destinations : ''));
        let frase = ACAO[mod] || 'siga em frente', saida = null;
        if (rot && s.maneuver.exit) { saida = s.maneuver.exit; frase = `na rotatória, pegue a ${saida}ª saída`; }
        else if (t === 'off ramp') frase = mod.includes('left') ? 'pegue a saída à esquerda' : 'pegue a saída à direita';
        manobras.push({ m, ang: ANG[mod] || 0, rua, frase, saida });
      }
      m += s.distance;
    }
    manobras.push({ m: total, ang: 0, rua: destino, frase: 'você chega ao destino', fim: true });
    return { pts, ac, total, duracao: r.duration, manobras, destino };
  }

  // ponto da rota mais perto da posição. Procura primeiro perto de onde estava,
  // para não pular quando a rota passa duas vezes pela mesma rua.
  function encaixa(rota, p, antes) {
    // peso: entre dois trechos vizinhos, prefere o que continua de onde estava
    const busca = (de, ate, peso) => {
      let melhor = { d: Infinity, m: 0, i: 1 }, menor = Infinity;
      const kx = Math.cos(p[0] * RAD) * 111195, ky = 111195;
      for (let i = 1; i < rota.pts.length; i++) {
        if (rota.ac[i] < de || rota.ac[i - 1] > ate) continue;
        const a = rota.pts[i - 1], b = rota.pts[i];
        const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky;
        const l2 = dx * dx + dy * dy, f = l2 ? limita(-(ax * dx + ay * dy) / l2, 0, 1) : 0;
        const d = Math.hypot(ax + dx * f, ay + dy * f);
        const m = rota.ac[i - 1] + (rota.ac[i] - rota.ac[i - 1]) * f, custo = d + (antes == null ? 0 : Math.abs(m - antes) * peso);
        if (custo < menor - 0.01) { menor = custo; melhor = { d, m, i }; }
      }
      return melhor;
    };
    if (antes != null) { const perto = busca(antes - 80, antes + 600, .1); if (perto.d <= 45) return perto; }
    return busca(-1, Infinity, .01);
  }
  function ponto(rota, m) {
    let i = 1; while (i < rota.ac.length - 1 && rota.ac[i] < m) i++;
    const f = limita((m - rota.ac[i - 1]) / ((rota.ac[i] - rota.ac[i - 1]) || 1), 0, 1), a = rota.pts[i - 1], b = rota.pts[i];
    return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], rumo: rumo(a, b) };
  }
  const proxima = (rota, m) => rota.manobras.find(x => x.m > m + 3) || rota.manobras[rota.manobras.length - 1];

  const novoEstado = () => ({ longe: {}, perto: {}, siga: {}, ultimo: -1e9, chegou: false });
  // devolve o aviso a mandar agora, ou null. ms = velocidade em m/s, t = segundos
  function aviso(rota, est, m, ms, t) {
    if (est.chegou) return null;
    if (rota.total - m <= 35) { est.chegou = true; return 'Você chegou ao destino'; }
    const n = proxima(rota, m), k = rota.manobras.indexOf(n), d = n.m - m;
    const antes = limita(ms * 15, 200, 1200), perto = limita(ms * 4, 35, 130);
    const manda = s => { est.ultimo = t; return s; };
    if (n.fim) {
      if (!est.longe[k] && d <= antes) { est.longe[k] = true; return manda(`Em ${texto(d)}, você chega ao destino`); }
    } else {
      if (!est.perto[k] && d <= perto && (!est.longe[k] || t - est.ultimo >= (est.soAgora ? 2 : 5))) {
        est.longe[k] = est.perto[k] = true;
        return manda(`Agora, ${n.frase}` + (n.rua ? ` (${n.rua})` : ''));
      }
      if (!est.longe[k] && d <= antes) {
        est.longe[k] = true;
        if (est.soAgora) return null; // o painel já mostra a distância
        let s = `Em ${texto(d)}, ${n.frase}` + (n.rua ? ` (${n.rua})` : '');
        const q = rota.manobras[k + 1];
        if (q && !q.fim && q.m - n.m < Math.max(120, ms * 6)) { est.longe[k + 1] = true; s += `, depois ${q.frase}`; }
        return manda(s);
      }
    }
    if (!est.soAgora && !est.siga[k] && !est.longe[k] && d > Math.max(1500, antes + 500) && t - est.ultimo >= 8) {
      est.siga[k] = true; return manda(`Siga em frente por ${texto(d)}`);
    }
    return null;
  }

  // painel ao vivo na tela de música. Só sinais que a letra do relógio tem.
  // AGORA uns 6 s antes da curva (40 a 150 m). Depois que aparece, fica mesmo freando;
  // só volta a mostrar a distância se o carro parar longe da curva (semáforo).
  function ehAgora(rota, est, m, ms) {
    const n = proxima(rota, m), k = rota.manobras.indexOf(n), d = n.m - m;
    if (n.fim) return false;
    if (d <= limita(ms * 6, 40, 150)) est.agora = k;
    else if (est.agora === k && ms < 1.5) est.agora = null;
    return est.agora === k;
  }
  // a chamada é renovada a cada 4 s, mas o que é urgente passa na frente
  const podeEnviar = (passou, mudouCurva, mudouAgora, mudouTexto) => passou >= (mudouAgora || mudouTexto ? 900 : mudouCurva ? 1500 : 4000);
  function painel(rota, m, chegou, agora) {
    if (chegou) return { titulo: 'CHEGOU', linha: rota.destino, chamada: 'CHEGOU' };
    const n = proxima(rota, m), d = texto(n.m - m), a = n.ang;
    const sinal = n.fim ? 'Fim' : n.saida ? 'Saída ' + n.saida : Math.abs(a) >= 180 ? 'Retorno' : a >= 90 ? '>>' : a > 0 ? '>' : a <= -90 ? '<<' : a < 0 ? '<' : '^';
    const f = n.fim ? 'Destino' : n.saida ? 'Rotatória' : n.frase[0].toUpperCase() + n.frase.slice(1);
    return { titulo: sinal + ' ' + d, linha: f + (n.rua ? ', ' + n.rua : ''), chamada: sinal + ' ' + (agora ? 'AGORA' : fino(n.m - m)), agora: !!agora };
  }
  function comando(cmd, dados) {
    const n = dados.length + 5, p = new Uint8Array(n);
    p.set([0xFE, 0xEA, 32 + (n >> 8), n & 255, cmd]); p.set(dados, 5);
    return p;
  }
  // 68 = música (0 título, 1 artista), 123 = tocando
  const musica = (tipo, t) => comando(68, [tipo, ...new TextEncoder().encode(t)]);
  // comando 65 = notificação, tipo 11 = "outros"
  function pacote(t) {
    let b = new TextEncoder().encode('Rota:' + t);
    const n = b.length + 6, p = new Uint8Array(n);
    p.set([0xFE, 0xEA, 32 + (n >> 8), n & 255, 65, 11]); p.set(b, 6);
    return p;
  }
  /* ---- busca de lugares ---- */
  const limpa = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f'\u2019`]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const ABREV = { av: 'avenida', r: 'rua', rod: 'rodovia', st: 'setor', jd: 'jardim', pq: 'parque', hosp: 'hospital' };
  const palavras = t => limpa(t).split(' ').filter(x => x && !/^(de|da|do|das|dos|e|o|a|no|na|em)$/.test(x)).map(x => ABREV[x] || x);
  // mais parecido primeiro, depois mais perto; tira repetidos
  function ordena(q, lista, perto) {
    const todas = palavras(q), querRua = /^(rua|avenida|rodovia|alameda|travessa)$/.test(todas[0]);
    const nota = x => {
      const n = palavras(x.nome), r = palavras(x.desc), pq = x.cidade ? todas.filter(w => w !== 'cidade') : todas; let c = 0;
      for (const w of pq) c += n.includes(w) ? 0 : r.includes(w) ? .2 : w.length > 3 && n.some(y => y.startsWith(w) || (y.length > 3 && w.startsWith(y))) ? .5 : 1;
      if (x.rua && !querRua) c += .4;
      if (n.join(' ') === pq.join(' ')) c -= .5;
      return c;
    };
    const peso = x => x.nota + (x.cidade ? 0 : x.km / 60); // cidade pode estar longe
    const l = lista.map(x => ({ ...x, km: perto ? metros(perto, x.p) / 1000 : 0, nota: nota(x) })).sort((a, b) => peso(a) - peso(b));
    const melhor = Math.min(...l.map(x => x.nota)), sai = [];
    for (const x of l) {
      if (melhor < .7 && x.nota >= 1) continue;
      if (sai.some(y => limpa(y.nome) === limpa(x.nome) && (metros(x.p, y.p) < 200 || (x.rua && x.desc === y.desc) || (x.cidade && y.cidade)))) continue;
      sai.push(x);
    }
    return sai.slice(0, 8);
  }
  // escreve do jeito que o mapa conhece: Av. -> Avenida, mcdonalds -> McDonald's
  const arruma = q => q.trim().replace(/^av\.?\s+/i, 'Avenida ').replace(/^r\.?\s+/i, 'Rua ').replace(/^rod\.?\s+/i, 'Rodovia ')
    .replace(/\b(mc ?donald|bob|habib|sam|wendy|domino)s\b/gi, (_, a) => a.replace(/ /g, '') + "'s");
  // 'lat, lon' colado do Google Maps, ou link completo com as coordenadas
  function coordenadas(q) {
    const m = q.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
    return m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? [+m[1], +m[2]] : null;
  }
  /* Plus Code do Google Maps, inteiro (588M8PXX+XX) ou curto com a cidade (8PXX+XX Goiânia) */
  const LET = '23456789CFGHJMPQRVWX', PASSO = [20, 1, .05, .0025, .000125];
  function achaPlus(q) {
    const m = q.toUpperCase().match(/(?:^|[^A-Z0-9])((?:[23456789CFGHJMPQRVWX]{2}){2,4})\s?\+\s?([23456789CFGHJMPQRVWX]{2,5})(?![A-Z0-9])/);
    if (!m) return null;
    const resto = q.slice(m.index + m[0].length).replace(/\s-\s*GO\b/i, '').split(',').map(x => x.trim()).filter(x => x && !/^(brasil|brazil|goiás|goias|state of goiás|go|\d{5}-?\d{3})$/i.test(x));
    return { antes: m[1], depois: m[2], curto: m[1].length < 8, cidade: resto[resto.length - 1] || '' };
  }
  function lePlus(antes, depois) {
    const c = antes + depois; let la = -90, lo = -180, a = 0, b = 0;
    for (let i = 0; i < 5; i++) { la += LET.indexOf(c[2 * i]) * PASSO[i]; lo += LET.indexOf(c[2 * i + 1]) * PASSO[i]; }
    a = b = PASSO[4];
    for (const x of c.slice(10)) { a /= 5; b /= 4; const n = LET.indexOf(x); la += Math.floor(n / 4) * a; lo += (n % 4) * b; }
    return [la + a / 2, lo + b / 2];
  }
  // completa o código curto com a região de ref e escolhe o quadrado mais perto dela
  function plusCode(x, ref) {
    if (!x.curto) return lePlus(x.antes, x.depois);
    const falta = (8 - x.antes.length) / 2, passo = PASSO[falta - 1]; let pre = '', la = ref[0] + 90, lo = ref[1] + 180;
    for (let i = 0; i < falta; i++) { const a = Math.floor(la / PASSO[i] + 1e-9), b = Math.floor(lo / PASSO[i] + 1e-9); pre += LET[a] + LET[b]; la -= a * PASSO[i]; lo -= b * PASSO[i]; }
    return lePlus(pre + x.antes, x.depois).map((v, i) => v - ref[i] > passo / 2 ? v - passo : ref[i] - v > passo / 2 ? v + passo : v);
  }
  const api = { achaPlus, plusCode, limpa, arruma, ordena, coordenadas, metros, rumo, texto, monta, encaixa, ponto, proxima, novoEstado, aviso, pacote, limita, painel, ehAgora, podeEnviar, comando, musica };
  if (typeof module !== 'undefined') module.exports = api; else raiz.Nav = api;
})(this);
