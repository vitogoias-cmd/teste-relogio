// Tela, GPS, rede e Bluetooth
const $ = i => document.getElementById(i);
const SERV = '0000feea-0000-1000-8000-00805f9b34fb', CANAL = '0000fee2-0000-1000-8000-00805f9b34fb';

/* ---------- relógio ---------- */
let dev = null, canal = null, fila = Promise.resolve(), conectando = null;
function statusRelogio(t, classe = '') { for (const i of ['relogio', 'relogioNav']) { $(i).textContent = t; $(i).className = 'st ' + classe; } }
function conecta() {
  if (conectando) return conectando;
  conectando = (async () => {
    const limite = new Promise((_, r) => setTimeout(() => r(new Error('o relógio não respondeu')), 12000));
    await Promise.race([limite, (async () => {
      const g = await dev.gatt.connect(), s = await g.getPrimaryService(SERV);
      canal = await s.getCharacteristic(CANAL);
    })()]);
    statusRelogio('Haylou conectado', 'bom');
  })().finally(() => { conectando = null; });
  return conectando;
}
// tenta reconectar sozinho até conseguir
async function volta(d) {
  while (d === dev && !(canal && d.gatt.connected)) {
    try { await conecta(); } catch { statusRelogio('Haylou desconectado, tentando voltar', 'ruim'); await new Promise(r => setTimeout(r, 4000)); }
  }
}
async function procura(op) {
  if (!navigator.bluetooth) return statusRelogio('Este navegador não tem Bluetooth. Abra no app Bluefy.', 'ruim');
  try {
    statusRelogio('Procurando...');
    const d = await navigator.bluetooth.requestDevice({ ...op, optionalServices: [SERV] });
    if (d !== dev) { d.addEventListener('gattserverdisconnected', () => { canal = null; statusRelogio('Haylou desconectado, tentando voltar', 'ruim'); volta(d); }); dev = d; }
    canal = null; statusRelogio('Conectando...'); await conecta();
    avisa('Relógio pronto para navegar');
  } catch (e) { statusRelogio('Não conectou: ' + (e.message || e), 'ruim'); }
}
// um envio de cada vez, para aviso e painel não se misturarem
let vez = Promise.resolve();
function escreve(p) {
  const r = vez.then(async () => {
    if (!canal) throw new Error('sem relógio');
    for (let i = 0; i < p.length; i += 180) { const f = p.slice(i, i + 180); await (canal.writeValueWithoutResponse ? canal.writeValueWithoutResponse(f) : canal.writeValue(f)); }
  });
  vez = r.catch(() => {}); return r;
}
let pTitulo = '', pLinha = '', pOcupado = false, pCanal = null;
/* Tela de chamada: o relógio fica aceso enquanto 'toca'. Tipo 0 = chamada, 255 = encerra. */
let ultP = null, cEm = 0, cLinha = '', cAgora = false, cTexto = '', cAberta = false;
const porChamada = () => $('modoChamada').checked;
async function painelChamada(x) {
  const tx = x.chamada || x.titulo;
  if (!Nav.podeEnviar(Date.now() - cEm, x.linha !== cLinha, !!x.agora !== cAgora, $('rapido').checked && tx !== cTexto)) return;
  pOcupado = true; cEm = Date.now(); cAberta = true; cLinha = x.linha; cAgora = !!x.agora; cTexto = tx;
  try { await escreve(Nav.comando(65, [0, ...new TextEncoder().encode(tx)])); } catch { cEm = 0; } finally { pOcupado = false; }
}
function encerraChamada() {
  if (!cAberta) return; cAberta = false; cEm = 0; cLinha = ''; cAgora = false; cTexto = '';
  escreve(Nav.comando(65, [255])).catch(() => {});
}
async function painel(x) {
  ultP = x;
  if (porChamada() && (!ativo || est.chegou)) return;
  if (!canal || !dev.gatt.connected || pOcupado) return;
  if (porChamada()) return painelChamada(x);
  pOcupado = true;
  try {
    if (pCanal !== canal) { await escreve(Nav.comando(123, [1])); pCanal = canal; pTitulo = pLinha = ''; }
    if (x.linha !== pLinha) { await escreve(Nav.musica(1, x.linha)); pLinha = x.linha; }
    if (x.titulo !== pTitulo) { await escreve(Nav.musica(0, x.titulo)); pTitulo = x.titulo; }
  } catch { pCanal = null; } finally { pOcupado = false; }
}
async function manda(t, quando) {
  for (let v = 0; ; v++) {
    try {
      if (!canal || !dev.gatt.connected) await conecta();
      if (Date.now() - quando > 12000) return; // instrução velha não serve mais
      const p = Nav.pacote(t);
      await escreve(p);
      statusRelogio('Haylou conectado', 'bom'); return;
    } catch (e) { canal = null; if (v || Date.now() - quando > 12000) { statusRelogio('Aviso não chegou ao Haylou', 'ruim'); return; } }
  }
}
let pendente = null, enviando = false;
// guarda só o aviso mais novo: se o relógio atrasar, não manda instrução velha
function avisa(t) {
  $('ultimo').textContent = t;
  if (!dev || (ativo && porChamada() && !est.chegou)) return; // na chamada, um aviso taparia o painel
  pendente = { t, q: Date.now() }; if (enviando) return;
  enviando = true;
  fila = (async () => { while (pendente) { const x = pendente; pendente = null; await manda(x.t, x.q); } })().finally(() => { enviando = false; });
}
$('achar').onclick = () => procura({ filters: [{ services: [SERV] }, { namePrefix: 'HAYLOU' }, { namePrefix: 'Haylou' }] });
$('todos').onclick = () => procura({ acceptAllDevices: true });

/* ---------- rede ---------- */
async function json(u, ms = 15000) {
  const c = new AbortController(), k = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(u, { signal: c.signal }); if (!r.ok) throw new Error('erro ' + r.status); return await r.json(); }
  finally { clearTimeout(k); }
}
const TIPO = { mall: 'Shopping', supermarket: 'Supermercado', department_store: 'Loja', pharmacy: 'Farmácia', fuel: 'Posto', hospital: 'Hospital', clinic: 'Clínica', restaurant: 'Restaurante', fast_food: 'Lanchonete', cafe: 'Café', bar: 'Bar', bakery: 'Padaria', bank: 'Banco', school: 'Escola', university: 'Universidade', hotel: 'Hotel', bus_station: 'Terminal', stadium: 'Estádio', park: 'Parque', place_of_worship: 'Igreja', doityourself: 'Material de construção', suburb: 'Bairro', neighbourhood: 'Bairro', city: 'Cidade', town: 'Cidade', police: 'Polícia', cinema: 'Cinema' };
// só Goiás: [oeste, norte, leste, sul]. A caixa pega um pouco dos vizinhos, por isso também confere o nome do estado.
const CAIXA = [-53.3, -12.3, -45.9, -19.5], emGoias = t => /, Goiás(, Região|, Brasil|, \d{5}|$)/.test(t);
const tipo = (k, v) => TIPO[v] || (k === 'shop' ? 'Loja' : '');
async function lugares(q, perto) {
  const junta = a => a.filter(Boolean).filter((x, i, l) => l.indexOf(x) === i).join(', ');
  const co = Nav.coordenadas(q);
  if (co) return { lista: [{ nome: 'Local marcado no mapa', desc: co.join(', '), p: co, km: perto ? Nav.metros(perto, co) / 1000 : 0 }] };
  const nomi = async (p, soPerto) => {
    let u = 'https://nominatim.openstreetmap.org/search?format=json&limit=20&countrycodes=br&accept-language=pt-BR&' + p;
    const c = perto && soPerto ? [perto[1] - .4, perto[0] + .4, perto[1] + .4, perto[0] - .4].map(n => n.toFixed(2)) : CAIXA;
    u += `&bounded=1&viewbox=${c}`;
    return (await json(u, 10000)).filter(x => emGoias(x.display_name)).map(x => {
      const s = x.display_name.split(', ').filter(y => !/^(Região |Brasil$|\d{5}-?\d{3}$)/.test(y)), k = /^\d+\w?$/.test(s[0]) ? 2 : 1;
      return { nome: k === 2 ? `${s[1]}, ${s[0]}` : s[0], desc: junta([tipo(x.class, x.type), ...s.slice(k, k + 3), x.display_name.includes('Goiânia') ? 'Goiânia' : '']), p: [+x.lat, +x.lon], rua: x.class === 'highway', cidade: /^(city|town|village|municipality)$/.test(x.addresstype) };
    });
  };
  // Photon: acha melhor por nome. Recebe só a região aproximada (cerca de 1 km).
  const photon = async () => {
    let u = `https://photon.komoot.io/api/?limit=15&bbox=${[CAIXA[0], CAIXA[3], CAIXA[2], CAIXA[1]]}&q=${encodeURIComponent(q)}`;
    if (perto) u += `&lat=${perto[0].toFixed(2)}&lon=${perto[1].toFixed(2)}&zoom=12&location_bias_scale=0.2`;
    return (await json(u, 7000)).features.filter(f => f.properties.state === 'Goiás').map(f => {
      const x = f.properties, c = f.geometry.coordinates, end = x.street ? x.street + (x.housenumber ? ', ' + x.housenumber : '') : '';
      return { nome: x.name || end, desc: junta([tipo(x.osm_key, x.osm_value), x.name ? end : '', x.district, x.city]), p: [c[1], c[0]], rua: x.osm_key === 'highway' };
    }).filter(x => x.nome);
  };
  const porNome = async () => {
    const certo = Nav.arruma(q), espera = ms => new Promise(z => setTimeout(z, ms));
    let extra = [], nota = '', falhou = null; const bonus = photon().then(x => { extra = x; }, () => {});
    let l = []; const soma = async (t, soPerto) => {
      try { l.push(...await nomi('q=' + encodeURIComponent(t).replace('%26featureType%3D', '&featureType='), soPerto)); falhou = null; } catch (e) { falhou = e; }
    };
    const ordem = () => Nav.ordena(q, [...l, ...extra], perto), bom = () => { const o = ordem(); return o.length > 0 && o[0].nota < .7; };
    await soma(certo, !!perto);
    await Promise.race([bonus, espera(bom() ? 700 : 2500)]); // o segundo serviço ajuda, mas não segura a busca
    const o1 = ordem()[0];
    if (!/\d/.test(certo) && !(o1 && o1.nota <= -.5)) { // sem nome igual por perto: pode ser uma cidade
      await espera(1000); await soma(certo.replace(/^cidade d[eo] /i, '') + '&featureType=settlement', false);
    }
    const semNum = certo.replace(/(,\s*|\s+n?º?\s*)\d+\w?(?=\s*(,|$))/, '');
    if (!bom() && semNum !== certo && /^(rua|avenida|rodovia|alameda|travessa)\b/i.test(certo)) {
      await espera(1000); const n = l.length; await soma(semNum, !!perto);
      if (l.length > n) nota = 'Não achei o número. A rota vai até a rua.';
    } else if (!bom() && perto) { await espera(1000); await soma(certo, false); }
    const lista = ordem(); if (!lista.length && falhou) throw falhou;
    return { lista, nota };
  };
  const plus = Nav.achaPlus(q);
  if (plus) {
    let ref = perto, nota = 'Confira a distância e toque no destino.';
    if (plus.curto && plus.cidade) {
      const c = Nav.ordena(plus.cidade, await nomi('q=' + encodeURIComponent(plus.cidade) + '&featureType=settlement', false), perto).find(x => x.nota < .7);
      if (c) ref = c.p; else nota = 'Não achei a cidade do código. Usei a região onde você está: confira a distância.';
    }
    const p = Nav.plusCode(plus, ref);
    if (p[1] < CAIXA[0] || p[1] > CAIXA[2] || p[0] > CAIXA[1] || p[0] < CAIXA[3]) return { lista: [], nota: 'Esse código fica fora de Goiás.' };
    return { lista: [{ nome: `Plus Code ${plus.antes}+${plus.depois}`, desc: plus.cidade, p }], nota };
  }
  const cep = q.match(/^\D*(\d{5})-?(\d{3})(?!\d)(.*)$/);
  if (!cep) return porNome();
  const v = await json(`https://viacep.com.br/ws/${cep[1]}${cep[2]}/json/`);
  if (v.erro) return { lista: [], nota: 'Esse CEP não existe.' };
  if (v.uf !== 'GO') return { lista: [], nota: `Esse CEP é de ${v.localidade}, ${v.uf}. A busca é só em Goiás.` };
  const num = (cep[3].match(/\d+/) || [''])[0], cid = encodeURIComponent(v.localidade);
  if (v.logradouro) {
    if (num) { const a = await nomi(`street=${encodeURIComponent(num + ' ' + v.logradouro)}&city=${cid}`); if (a.length) return { lista: a }; }
    const b = await nomi(`street=${encodeURIComponent(v.logradouro)}&city=${cid}`);
    if (b.length) return { lista: b, nota: num ? 'Não achei o número. A rota vai até a rua.' : 'O CEP indica a rua, não a porta.' };
  }
  const c = await nomi('q=' + encodeURIComponent([v.bairro, v.localidade, v.uf].filter(Boolean).join(', ')));
  return { lista: c, nota: 'Não achei a rua no mapa. Estes são pontos aproximados.' };
}
async function calcula(de, para, nome, rumo) {
  let q = `route/v1/driving/${de[1].toFixed(6)},${de[0].toFixed(6)};${para[1].toFixed(6)},${para[0].toFixed(6)}?overview=full&geometries=geojson&steps=true`;
  const tent = rumo == null ? [q] : [q + `&bearings=${Math.round(rumo) % 360},60;`, q];
  let erro;
  for (const u of tent) for (const b of ['https://router.project-osrm.org/', 'https://routing.openstreetmap.de/routed-car/']) {
    try { const j = await json(b + u); if (j.code === 'Ok') return Nav.monta(j, nome); erro = new Error(j.code); } catch (e) { erro = e; }
  }
  throw erro;
}

/* ---------- GPS ---------- */
function lePosicao() {
  return new Promise((ok, ruim) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition(p => ok([p.coords.latitude, p.coords.longitude]), e => ruim(new Error(e.code === 1 ? 'permita a localização para este app nos Ajustes do iPhone' : 'sem sinal de GPS agora')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 })
    : ruim(new Error('este navegador não tem GPS')));
}

/* ---------- escolha do destino ---------- */
let aqui = null, rota = null, alvo = null;
const msg = (t, c = '') => { $('msg').textContent = t; $('msg').className = 'st ' + c; };
$('busca').onsubmit = async ev => {
  ev.preventDefault(); const q = $('q').value.trim(); if (!q) return;
  $('q').blur(); $('lista').replaceChildren(); $('resumo').hidden = true; $('buscar').disabled = true;
  try {
    msg('Lendo o GPS...'); aqui = await lePosicao();
    msg('Procurando...'); const r = await lugares(q, aqui);
    msg(r.lista.length ? (r.nota || 'Toque no destino certo.') : (r.nota || 'Não achei esse lugar em Goiás. Tente o nome da rua, ou copie as coordenadas no Google Maps e cole aqui.'), r.lista.length ? '' : 'ruim');
    for (const x of r.lista) { const b = document.createElement('button'); b.type = 'button'; b.className = 's lugar'; b.textContent = x.nome;
      const d = document.createElement('span'), km = aqui ? Nav.metros(aqui, x.p) : null; d.className = 'onde'; d.textContent = [km == null ? '' : 'a ' + Nav.texto(km), x.desc].filter(Boolean).join(' · '); b.append(d); b.onclick = () => escolhe(x); $('lista').append(b); }
  } catch (e) { msg('Não deu certo: ' + (e.name === 'AbortError' ? 'a internet demorou demais' : e.message), 'ruim'); }
  finally { $('buscar').disabled = false; }
};
async function escolhe(x) {
  msg('Calculando a rota...'); $('resumo').hidden = true;
  try {
    alvo = { p: x.p, nome: x.nome };
    rota = await calcula(aqui, alvo.p, alvo.nome);
    $('lista').replaceChildren(); msg('');
    $('rnome').textContent = alvo.nome;
    $('rinfo').textContent = `${Nav.texto(rota.total)}, cerca de ${Math.max(1, Math.round(rota.duracao / 60))} min sem trânsito`;
    $('trava').hidden = 'wakeLock' in navigator; $('resumo').hidden = false;
  } catch (e) { msg('Não consegui calcular a rota: ' + e.message, 'ruim'); }
}

/* ---------- navegação ---------- */
let mapa, linha, seta, est, prog, ativo = false, vigia = null, relogioSim = null, trava = null, fora = 0, recalcEm = 0, recalculando = false, ant = null, ultGps = 0, sim = false, viagem = 0, bolso = false;
function preparaMapa() {
  if (!mapa) {
    mapa = L.map('mapa', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, fadeAnimation: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(mapa);
    linha = L.polyline([], { color: '#25d07f', weight: 9, opacity: .95 }).addTo(mapa);
  }
  mapa.invalidateSize(); linha.setLatLngs(rota.pts); mapa.setView(rota.pts[0], 17, { animate: false });
  if (!seta) seta = L.marker(rota.pts[0], { icon: L.divIcon({ className: '', iconSize: [34, 34], html: '<svg class="eu" viewBox="0 0 24 24"><path fill="#fff" stroke="#0b0f0d" stroke-width="1.5" d="M12 1l9 21-9-5-9 5z"/></svg>' }) }).addTo(mapa);
}
async function acorda() { try { if (navigator.wakeLock && !trava) { trava = await navigator.wakeLock.request('screen'); trava.addEventListener('release', () => { trava = null; }); } } catch { trava = null; } }
document.addEventListener('visibilitychange', () => { if (ativo && document.visibilityState === 'visible') acorda(); });

function comeca(simulado) {
  if (!rota) return;
  sim = simulado; ativo = true; viagem++; est = Nav.novoEstado(); est.soAgora = !$('todosAvisos').checked; pTitulo = pLinha = ''; pCanal = null; prog = 0; fora = 0; recalcEm = 0; ant = null; ultGps = Date.now();
  $('inicio').hidden = true; $('nav').hidden = false; preparaMapa(); acorda(); $('gpsNav').textContent = simulado ? 'Simulação' : 'Procurando GPS...';
  avisa(`Rota iniciada, ${Nav.texto(rota.total)}`); est.ultimo = Date.now() / 1000;
  if (simulado) {
    const ms = Nav.limita(+$('kmh').value || 60, 10, 200) / 3.6; let m = 0, t0 = performance.now();
    const passo = () => { const t = performance.now(); m = Math.min(rota.total, m + ms * (t - t0) / 1000); t0 = t; const q = Nav.ponto(rota, m); posicao(q.p, ms, 5, q.rumo); };
    passo(); relogioSim = setInterval(passo, 1000);
  } else vigia = navigator.geolocation.watchPosition(p => posicao([p.coords.latitude, p.coords.longitude], p.coords.speed, p.coords.accuracy, p.coords.heading),
    e => { $('gpsNav').textContent = e.code === 1 ? 'GPS sem permissão' : 'Sem sinal de GPS'; }, { enableHighAccuracy: true, maximumAge: 1000 });
}
function termina() {
  saiBolso(); encerraChamada(); ultP = null;
  ativo = false; viagem++;
  if (vigia !== null) navigator.geolocation.clearWatch(vigia); clearInterval(relogioSim); vigia = relogioSim = null;
  if (trava) { trava.release().catch(() => {}); trava = null; }
  $('nav').hidden = true; $('inicio').hidden = false; $('resumo').hidden = true; rota = null;
}
function posicao(p, vel, prec, head) {
  if (!ativo) return;
  const t = Date.now() / 1000; ultGps = Date.now();
  if (prec > 100) { $('gpsNav').textContent = 'GPS fraco'; return; }
  $('gpsNav').textContent = sim ? 'Simulação' : 'GPS ok';
  if (vel == null || vel < 0 || Number.isNaN(vel)) vel = ant && t > ant.t ? Nav.metros(ant.p, p) / (t - ant.t) : 0;
  vel = Math.min(vel, 70);
  const e = Nav.encaixa(rota, p, prog), naRota = e.d <= Math.max(45, prec * 1.5);
  const r = head != null && head >= 0 && vel > 1.5 ? head : ant && Nav.metros(ant.p, p) > 6 ? Nav.rumo(ant.p, p) : ant ? ant.r : Nav.ponto(rota, e.m).rumo;
  if (!ant || Nav.metros(ant.p, p) > 6 || t - ant.t > 5) ant = { p, t, r };
  let onde = p;
  if (naRota) {
    fora = 0; prog = e.m; const q = Nav.ponto(rota, prog); onde = q.p;
    const a = Nav.aviso(rota, est, prog, vel, t); if (est.chegou) encerraChamada(); if (a) avisa(a);
    painel(Nav.painel(rota, prog, est.chegou, Nav.ehAgora(rota, est, prog, vel)));
  } else if (!est.chegou && ++fora >= 3) recalcula(p, vel > 2 ? r : null);
  desenha(onde, naRota ? Nav.ponto(rota, prog).rumo : r, vel);
}
async function recalcula(p, rumo) {
  if (recalculando || Date.now() - recalcEm < 12000) return;
  recalculando = true; recalcEm = Date.now(); const v = viagem; avisa('Recalculando a rota'); painel({ titulo: 'Recalculando', linha: 'Fora da rota' });
  try {
    const nova = await calcula(p, alvo.p, alvo.nome, rumo);
    if (v !== viagem) return;
    rota = nova; est = Nav.novoEstado(); est.soAgora = !$('todosAvisos').checked; est.ultimo = Date.now() / 1000; prog = 0; fora = 0; linha.setLatLngs(rota.pts);
    avisa(`Nova rota, ${Nav.texto(rota.total)}`);
  } catch { if (v === viagem) $('gpsNav').textContent = 'Sem internet para recalcular'; }
  finally { recalculando = false; }
}
function desenha(p, rumo, vel) {
  if (bolso) return; // tela preta: não gasta bateria desenhando
  mapa.setView(p, vel > 22 ? 16 : 17, { animate: false }); seta.setLatLng(p);
  seta.getElement().querySelector('svg').style.transform = `rotate(${rumo}deg)`;
  const m = prog || 0, n = Nav.proxima(rota, m), falta = rota.total - m;
  $('giro').setAttribute('transform', `rotate(${est.chegou ? 0 : n.ang} 12 12)`);
  $('dist').textContent = est.chegou ? 'Chegou!' : Nav.texto(n.m - m);
  $('rua').textContent = est.chegou ? alvo.nome : (n.saida ? `Rotatória, ${n.saida}ª saída: ` : '') + n.rua;
  $('vel').textContent = est.chegou ? 0 : Math.round(vel * 3.6);
  $('falta').textContent = (est.chegou ? 0 : falta / 1000).toFixed(1).replace('.', ',');
  $('cheg').textContent = new Date(Date.now() + (est.chegou ? 0 : rota.duracao * falta / rota.total * 1000)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (est.chegou && relogioSim) { clearInterval(relogioSim); relogioSim = null; }
}
// mantém a chamada viva mesmo com o carro parado
setInterval(() => {
  if (!ativo || est.chegou || !ultP || !porChamada()) return;
  painel(!sim && Date.now() - ultGps > 20000 ? { titulo: 'Sem GPS', linha: 'Sem GPS' } : ultP);
}, 1000);
addEventListener('pagehide', encerraChamada);
for (const i of ['modoChamada', 'modoMusica']) $(i).onchange = () => { $('soMusica').hidden = porChamada(); $('soChamada').hidden = !porChamada(); };
setInterval(() => { if (ativo && !sim && Date.now() - ultGps > 10000) $('gpsNav').textContent = 'Sem sinal de GPS'; }, 3000);
$('ir').onclick = () => comeca(false);
$('simular').onclick = () => comeca(true);
$('sair').onclick = termina;

/* ---------- modo bolso: tela preta, ligada e travada ---------- */
let some = null, segura = null;
function dica() {
  $('dica').textContent = (trava ? '' : 'Atenção: a tela pode apagar sozinha. Ajuste o Bloqueio Automático para Nunca. ') + 'Não aperte o botão lateral. Para sair, segure o dedo na tela por 2 segundos.';
  $('bolso').classList.add('ver'); clearTimeout(some); some = setTimeout(() => $('bolso').classList.remove('ver'), 5000);
}
async function entraBolso() { bolso = true; $('bolso').hidden = false; await acorda(); if (bolso) dica(); }
function saiBolso() { bolso = false; clearTimeout(segura); clearTimeout(some); $('bolso').hidden = true; }
const solta = () => { clearTimeout(segura); segura = null; };
$('abreBolso').onclick = entraBolso;
$('bolso').addEventListener('pointerdown', e => { e.preventDefault(); dica(); solta(); if (e.isPrimary) segura = setTimeout(saiBolso, 2000); });
for (const n of ['pointerup', 'pointercancel', 'pointerleave']) $('bolso').addEventListener(n, solta);
for (const n of ['touchstart', 'touchmove', 'contextmenu']) $('bolso').addEventListener(n, e => e.preventDefault(), { passive: false });
