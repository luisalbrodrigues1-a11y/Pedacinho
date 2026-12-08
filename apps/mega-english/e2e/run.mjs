/**
 * Testes ponta a ponta no build de produção, emulando um iPhone.
 * Uso: npm run build && npm run e2e   (servidor `vite preview` é iniciado aqui)
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Playwright pode estar instalado globalmente (CI) ou no projeto (npm i -D playwright).
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const PORT = 4179;
const BASE = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || 'test-results';
mkdirSync(SHOTS, { recursive: true });

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('preview não iniciou')), 20000);
  server.stdout.on('data', (d) => {
    if (String(d).includes(String(PORT))) {
      clearTimeout(t);
      resolve();
    }
  });
});

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push(`✓ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push(`✗ ${name}: ${e.message}`);
    throw e;
  }
}

const browser = await chromium.launch();
const iphone = devices['iPhone 13'];
const context = await browser.newContext({ ...iphone, locale: 'pt-BR', colorScheme: 'light', acceptDownloads: true });
await context.addInitScript(() => {
  // Registra chamadas de voz (sem áudio real no ambiente de teste) e evita a folha de compartilhamento.
  window.__spoken = [];
  const synth = window.speechSynthesis;
  if (synth) {
    synth.speak = (u) => {
      window.__spoken.push(u.text);
      setTimeout(() => u.onend && u.onend(new Event('end')), 30);
    };
  }
  navigator.canShare = () => false;
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

const count = (table) =>
  page.evaluate(
    (t) =>
      new Promise((res, rej) => {
        const r = indexedDB.open('mega-english');
        r.onsuccess = () => {
          const db = r.result;
          const q = db.transaction(t).objectStore(t).count();
          q.onsuccess = () => {
            res(q.result);
            db.close();
          };
          q.onerror = () => rej(q.error);
        };
        r.onerror = () => rej(r.error);
      }),
    table,
  );

const noOverflow = async (label) => {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  assert.ok(sw <= iw + 1, `${label}: rolagem horizontal (${sw} > ${iw})`);
};

try {
  await step('Dashboard carrega com dados iniciais reais', async () => {
    await page.goto(BASE);
    await page.getByRole('heading', { level: 1 }).filter({ hasText: 'Luís' }).waitFor();
    await page.getByText('novas sentenças').waitFor();
    const n = await page.locator('.hero .count .n').nth(1).textContent();
    assert.equal(n, '10');
    assert.equal(await count('cards'), 10);
    assert.equal(await count('reviews'), 0);
    await noOverflow('dashboard');
    await page.screenshot({ path: `${SHOTS}/01-dashboard.png` });
  });

  await step('Mineração lista os 10 cartões e busca funciona', async () => {
    await page.getByRole('link', { name: 'Mineração' }).click();
    await page.getByText('10 expressões').waitFor();
    await page.getByLabel('Buscar').fill('riddled');
    await page.locator('.card-row').first().waitFor();
    assert.equal(await page.locator('.card-row').count(), 1);
    await page.getByLabel('Buscar').fill('');
    await noOverflow('mineração');
    await page.screenshot({ path: `${SHOTS}/02-mining.png` });
  });

  await step('Cadastro de sentença com detecção de duplicata', async () => {
    await page.getByLabel('Nova sentença').click();
    await page.getByLabel('Sentença em inglês').fill('The instructions were straightforward.');
    await page.getByLabel('Expressão-alvo').fill('straightforward');
    await page.getByText('Possível duplicata').waitFor();
    await page.getByLabel('Sentença em inglês').fill('She brushed off the criticism with a smile.');
    await page.getByLabel('Expressão-alvo').fill('');
    await page.locator('.token-picker .tok', { hasText: 'brushed' }).click();
    await page.locator('.token-picker .tok', { hasText: 'off' }).click();
    assert.equal(await page.getByLabel('Expressão-alvo').inputValue(), 'brushed off');
    await page.getByLabel('Expressão-alvo').fill('brush off');
    await page.getByLabel('Significado no contexto').fill('ignorar, desdenhar');
    await page.getByLabel('Exemplos adicionais').fill('He brushed off my concerns.\nDon’t brush me off.');
    await page.screenshot({ path: `${SHOTS}/03-new-card.png`, fullPage: true });
    await page.getByRole('button', { name: 'Salvar cartão' }).click();
    await page.getByText('Agendamento (FSRS)').waitFor();
    assert.equal(await count('cards'), 11);
  });

  await step('Importação em lote JSON com prévia, validação e duplicatas', async () => {
    await page.goto(`${BASE}#/mine/import`);
    const payload = {
      cards: [
        { sentence: 'His argument was riddled with errors.', target: 'riddled with', meaning: 'repleto de' }, // duplicata exata
        { sentence: 'The plan backfired spectacularly.', target: 'backfire', highlight: 'backfired', meaning: 'sair pela culatra', tags: ['verb'] },
        { sentence: 'Without a target sentence.' }, // erro
      ],
      texts: [{ title: 'Small Talk', content: 'The plan backfired. Nobody saw it coming.', level: 'B2', cards: [{ sentence: 'Nobody saw it coming.', target: 'see something coming', highlight: 'saw it coming', meaning: 'prever' }] }],
    };
    await page.getByLabel('Conteúdo para importar').fill('Aqui está:\n```json\n' + JSON.stringify(payload, null, 2) + '\n```');
    await page.getByRole('button', { name: 'Pré-visualizar' }).click();
    await page.getByRole('heading', { name: 'Pré-visualização' }).waitFor();
    await page.getByText('Duplicata exata').waitFor();
    await page.getByText('Expressão-alvo ausente.').waitFor();
    await page.screenshot({ path: `${SHOTS}/04-import-preview.png`, fullPage: true });
    await page.getByRole('button', { name: /Importar 2 cartões e 1 texto/ }).click();
    await page.getByText('expressões').first().waitFor();
    assert.equal(await count('cards'), 13);
    assert.equal(await count('texts'), 1);
  });

  await step('Importação CSV e texto estruturado', async () => {
    await page.goto(`${BASE}#/mine/import`);
    await page.getByLabel('Conteúdo para importar').fill('sentence;target;meaning\nThe news sent shockwaves through the city.;send shockwaves;causar comoção');
    await page.getByRole('button', { name: 'Pré-visualizar' }).click();
    await page.getByRole('button', { name: /Importar 1 cartão/ }).click();
    await page.waitForURL(/#\/mine$/);
    assert.equal(await count('cards'), 14);
  });

  await step('Sessão de revisão: revelar, prévia de intervalos, responder e desfazer', async () => {
    await page.getByRole('link', { name: 'Revisão' }).click();
    await page.getByRole('button', { name: 'Leitura' }).click();
    await page.getByRole('button', { name: 'Começar' }).click();
    await page.locator('.flash .sentence').waitFor();
    await page.screenshot({ path: `${SHOTS}/05-review-front.png` });
    await page.getByRole('button', { name: 'Mostrar resposta' }).click();
    await page.locator('.rate.r3').waitFor();
    const ivls = await page.locator('.rate .ivl').allTextContents();
    assert.equal(ivls.length, 4);
    assert.ok(ivls.every((t) => t.trim().length > 0), 'intervalos visíveis');
    await noOverflow('revisão');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/06-review-back.png` });
    await page.locator('.rate.r3').click();
    await page.getByRole('button', { name: 'Mostrar resposta' }).waitFor();
    assert.equal(await count('reviews'), 1);
    await page.getByLabel('Desfazer última resposta').click();
    await page.getByText('Revisão desfeita.').waitFor();
    assert.equal(await count('reviews'), 0);
    // Responde 3 cartões, um deles com Again.
    for (const r of [1, 3, 4]) {
      await page.getByRole('button', { name: 'Mostrar resposta' }).click();
      await page.locator(`.rate.r${r}`).click();
      await page.waitForTimeout(150);
    }
    assert.equal(await count('reviews'), 3);
  });

  await step('Reprodução de áudio (voz do dispositivo)', async () => {
    await page.getByRole('button', { name: 'Mostrar resposta' }).click();
    await page.getByRole('button', { name: /Ouvir/ }).first().click();
    await page.waitForTimeout(300);
    const spoken = await page.evaluate(() => window.__spoken);
    const sentence = await page.locator('.flash .front .sentence').textContent();
    assert.ok(spoken.some((t) => t && sentence && sentence.includes(t.trim())), `fala registrada: ${JSON.stringify(spoken)}`);
  });

  await step('Cloze: lacuna, resposta digitada e verificação', async () => {
    await page.getByLabel('Encerrar sessão').click();
    await page.getByRole('link', { name: 'Revisão' }).click();
    await page.getByRole('button', { name: 'Cloze' }).click();
    await page.getByRole('button', { name: 'Começar' }).click();
    await page.locator('.cloze-blank').waitFor();
    await page.getByLabel('Resposta do cloze').fill('resposta errada');
    await page.getByRole('button', { name: 'Verificar' }).click();
    await page.locator('.cloze-feedback.bad').waitFor();
    await page.screenshot({ path: `${SHOTS}/07-cloze.png` });
    await page.locator('.rate.r1').click();
    assert.equal(await count('reviews'), 4);
  });

  await step('Persistência após fechar e reabrir', async () => {
    const before = { cards: await count('cards'), reviews: await count('reviews') };
    await page.close();
    const p2 = await context.newPage();
    await p2.goto(BASE);
    await p2.getByRole('heading', { level: 1 }).waitFor();
    const after = await p2.evaluate(
      () =>
        new Promise((res) => {
          const r = indexedDB.open('mega-english');
          r.onsuccess = () => {
            const db = r.result;
            const tx = db.transaction(['cards', 'reviews']);
            const a = tx.objectStore('cards').count();
            const b = tx.objectStore('reviews').count();
            tx.oncomplete = () => {
              res({ cards: a.result, reviews: b.result });
              db.close();
            };
          };
        }),
    );
    assert.deepEqual(after, before);
    globalThis.page2 = p2;
  });

  const p = globalThis.page2;

  await step('Progresso com dados reais e relatório para o ChatGPT', async () => {
    await p.getByRole('link', { name: 'Progresso' }).click();
    await p.getByText('Maturidade dos cartões').waitFor();
    await p.getByText('Histórico de erros').waitFor();
    await p.evaluate(() => {
      window.__copied = '';
      navigator.clipboard.writeText = async (t) => {
        window.__copied = t;
      };
    });
    await p.getByRole('button', { name: 'Copiar relatório' }).click();
    const report = await p.evaluate(() => window.__copied);
    assert.match(report, /Expressões mineradas: 14/);
    assert.match(report, /Revisões nos últimos 7 dias: 4/);
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${SHOTS}/08-progress.png` });
    await p.getByText('Carga futura (30 dias)').scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${SHOTS}/08b-progress-charts.png` });
  });

  await step('Leitor: mineração por toque a partir de um texto', async () => {
    await p.getByRole('link', { name: 'Textos' }).click();
    await p.getByText('Small Talk').click();
    await p.locator('.reader .tok', { hasText: 'Nobody' }).click();
    await p.getByRole('button', { name: 'Minerar' }).click();
    assert.equal(await p.getByLabel('Sentença em inglês').inputValue(), 'Nobody saw it coming.');
    await p.getByRole('button', { name: 'Fechar' }).click();
    await p.getByLabel('Limpar seleção').click();
    await p.getByLabel('Ler em voz alta').click();
    await p.waitForTimeout(400);
    const spoken = await p.evaluate(() => window.__spoken);
    assert.ok(spoken.includes('The plan backfired.'), 'leitura por sentença');
    await p.screenshot({ path: `${SHOTS}/09-reader.png` });
  });

  await step('Exportar backup, apagar tudo e restaurar', async () => {
    await p.goto(`${BASE}#/settings/backup`);
    const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Exportar backup completo' }).click()]);
    const file = `${SHOTS}/backup.json`;
    await download.saveAs(file);
    const data = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(data.format, 'mega-english-backup');
    assert.equal(data.cards.length, 14);
    assert.equal(data.reviews.length, 4);
    // Simula perda total dos dados.
    await p.evaluate(
      () =>
        new Promise((res) => {
          const r = indexedDB.open('mega-english');
          r.onsuccess = () => {
            const db = r.result;
            const tx = db.transaction(['cards', 'reviews', 'texts'], 'readwrite');
            ['cards', 'reviews', 'texts'].forEach((s) => tx.objectStore(s).clear());
            tx.oncomplete = () => {
              db.close();
              res();
            };
          };
        }),
    );
    await p.reload();
    await p.locator('input[type=file][accept*="json"]').setInputFiles(file);
    await p.getByRole('heading', { name: 'Restaurar backup' }).waitFor();
    await p.getByRole('button', { name: 'Substituir' }).click();
    await p.getByRole('dialog', { name: 'Substituir todos os dados?' }).getByRole('button', { name: 'Substituir' }).click();
    await p.getByText(/Restaurado: 14 cartões, 4 revisões/).waitFor();
    assert.equal(await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('mega-english'); r.onsuccess = () => { const q = r.result.transaction('reviews').objectStore('reviews').count(); q.onsuccess = () => res(q.result); }; })), 4);
  });

  await step('Funciona offline (service worker)', async () => {
    await p.goto(BASE);
    await p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return reg.active?.state;
    });
    await p.reload();
    await context.setOffline(true);
    await p.reload();
    await p.getByRole('heading', { level: 1 }).waitFor({ timeout: 8000 });
    await p.getByRole('link', { name: 'Progresso' }).click();
    await p.getByText('Maturidade dos cartões').waitFor();
    await context.setOffline(false);
  });

  await step('Modo escuro e responsividade (iPhone SE e desktop)', async () => {
    await p.emulateMedia({ colorScheme: 'dark' });
    await p.goto(BASE);
    await p.getByRole('heading', { level: 1 }).waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await p.screenshot({ path: `${SHOTS}/10-dashboard-dark.png` });
    await p.goto(`${BASE}#/review`);
    await p.getByRole('button', { name: 'Começar' }).click();
    await p.getByRole('button', { name: 'Mostrar resposta' }).click();
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${SHOTS}/11-review-dark.png` });
    await p.setViewportSize({ width: 320, height: 568 });
    for (const route of ['', 'mine', 'texts', 'progress', 'settings', 'mine/import']) {
      await p.goto(`${BASE}#/${route}`);
      await p.waitForTimeout(250);
      const { sw, iw } = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      assert.ok(sw <= iw + 1, `rota /${route} transborda em 320px (${sw})`);
    }
    await p.screenshot({ path: `${SHOTS}/12-se-progress.png` });
    await p.emulateMedia({ colorScheme: 'light' });
  });

  const desk = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
  const d = await desk.newPage();
  await step('Desktop: navegação lateral', async () => {
    await d.goto(BASE);
    await d.getByRole('heading', { level: 1 }).waitFor();
    await d.waitForTimeout(400);
    await d.screenshot({ path: `${SHOTS}/13-desktop.png` });
    await desk.close();
  });

  assert.deepEqual(errors, [], `Erros no console: ${errors.join(' | ')}`);
} finally {
  console.log(results.join('\n'));
  if (errors.length) console.log('Console errors:', errors);
  await browser.close();
  server.kill();
}
