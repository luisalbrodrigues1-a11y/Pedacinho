import{B as e,Dt as t,Et as n,Ft as r,G as i,Ot as a,R as o,U as s,W as c,jt as l,q as u}from"./index-vM0hAIEV.js";var d=e=>e===null?`—`:`${Math.round(e*100)}%`;function f(e){return e.replace(/\s+/g,` `).trim()}function p({cards:p,reviews:h,study:g,texts:_,settings:v,now:y=Date.now()}){let b=p.filter(e=>!e.deletedAt),x=new Map(b.map(e=>[e.id,e])),S=a(y,v.dayStartHour),C=o(h,g,v.dayStartHour),w=e(b),T=s(h,y-7*n),E=s(h,y-30*n),D=c(C,S),O=h.filter(e=>e.review>=y-7*n),k=u(b,h,v,y,25),A=b.filter(e=>e.state===2&&e.srs.scheduled_days>=21&&!e.suspended).sort((e,t)=>t.srs.stability-e.srs.stability),j=b.filter(e=>!e.suspended&&(e.state===1||e.state===3||e.state===2&&e.srs.scheduled_days<21)),M=_.filter(e=>!e.deletedAt).sort((e,t)=>t.studiedAt.localeCompare(e.studiedAt)).slice(0,5),N=[];if(N.push(`# Mega English — relatório de desempenho`),N.push(`Aluno: ${v.name} · Gerado em ${r(new Date(y))} · Nível estimado: B2 → C1 (leitura)`),N.push(``),N.push(`## Resumo`),N.push(`- Expressões mineradas: ${w.total} (novas ${w.new}, aprendendo ${w.learning}, jovens ${w.young}, maduras ${w.mature}, suspensas ${w.suspended})`),N.push(`- Revisões nos últimos 7 dias: ${O.length} · erros (Again): ${O.filter(e=>e.rating===1).length}`),N.push(`- Retenção real: 7 dias ${d(T.rate)} (n=${T.n}) · 30 dias ${d(E.rate)} (n=${E.n}) · meta FSRS ${Math.round(v.desiredRetention*100)}%`),N.push(`- Sequência atual: ${D.current} dia(s) · tempo de estudo (7 dias): ${l(i(C,t(S,-6),S))}`),N.push(``),N.push(`## Vocabulário ainda não consolidado (prioridade para os próximos textos)`),!k.length)N.push(`_Ainda não há dados suficientes de revisão para apontar dificuldades._`);else{N.push(`| Expressão | Sentença de origem | Lapsos | Erros (30d) | Retenção atual |`),N.push(`|---|---|---|---|---|`);for(let e of k)N.push(`| ${e.card.target} | ${f(e.card.sentence)} | ${e.lapses} | ${e.again30} | ${d(e.retrievability)} |`)}N.push(``);let P=h.filter(e=>e.rating===1&&e.review>=y-12096e5&&x.has(e.cardId)).sort((e,t)=>t.review-e.review);N.push(`## Erros recentes (14 dias)`),P.length||N.push(`_Nenhum erro registrado no período._`);let F=new Set;for(let e of P){if(F.has(e.cardId))continue;F.add(e.cardId);let t=x.get(e.cardId);if(N.push(`- **${t.target}** — "${f(t.sentence)}" (${t.meaning||`sem significado`}) · modo ${m(e.mode)}`),F.size>=15)break}if(N.push(``),N.push(`## Em aprendizagem (bom reforçar em contexto)`),N.push(j.length?j.slice(0,40).map(e=>e.target).join(`, `):`_Nenhuma._`),N.push(``),N.push(`## Consolidadas (maduras — não precisam de reforço)`),N.push(A.length?A.slice(0,60).map(e=>e.target).join(`, `):`_Nenhuma ainda._`),N.push(``),M.length){N.push(`## Textos estudados recentemente`);for(let e of M)N.push(`- ${e.studiedAt} — ${e.title}${e.level?` (${e.level})`:``}${e.theme?` · ${e.theme}`:``}`);N.push(``)}return N.push(`## Todas as expressões já mineradas (não repetir como novas)`),N.push(b.map(e=>e.target).sort((e,t)=>e.localeCompare(t)).join(`; `)||`_Nenhuma._`),N.push(``),N.push(`## Pedido ao professor`),N.push(`Com base nos dados acima, prepare o próximo texto i+1 (nível B2/C1) reutilizando naturalmente as expressões ainda não consolidadas, sem explicá-las de antemão. Depois, sugira de 8 a 12 novas sentenças para mineração no formato JSON do Mega English (objeto com "cards", campos sentence, target, highlight, meaning, translation, nuance, examples, ipa, level, tags, source). Não inclua expressões que já aparecem na lista de mineradas.`),N.join(`
`)}function m(e){return e===`listening`?`listening`:e===`cloze`?`cloze`:`reconhecimento`}function h(e){let t=e.now??Date.now(),n=u(e.cards.filter(e=>!e.deletedAt),e.reviews,e.settings,t,30),r=[`# Mega English — vocabulário que ainda não consolidei`,``];n.length||r.push(`Ainda não há dificuldades registradas.`);for(let e of n)r.push(`- ${e.card.target} — ${e.card.meaning||`?`} — exemplo: "${f(e.card.sentence)}" (lapsos ${e.lapses}, erros 30d ${e.again30})`);return r.push(``),r.push(`Por favor, escreva um texto (B2/C1) que reutilize essas expressões em contextos novos e me faça perguntas de interpretação.`),r.join(`
`)}var g=`Você é meu professor de inglês. Quando preparar sentenças para eu minerar, devolva SOMENTE um bloco de código JSON neste formato, compatível com o meu aplicativo Mega English:

\`\`\`json
{
  "cards": [
    {
      "sentence": "His anger slowly gave way to sadness.",
      "target": "give way to",
      "highlight": "gave way to",
      "meaning": "dar lugar a, ser substituído por",
      "translation": "A raiva dele aos poucos deu lugar à tristeza.",
      "nuance": "Indica uma transição gradual em que uma coisa substitui outra. Comum com emoções e mudanças de estado.",
      "examples": ["The rain gave way to sunshine.", "Panic gave way to relief when the call came."],
      "ipa": "/ɡɪv weɪ tuː/",
      "level": "B2",
      "tags": ["phrasal-verb", "emotions"],
      "source": "Texto: The Lighthouse Keeper"
    }
  ],
  "texts": [
    {
      "title": "The Lighthouse Keeper",
      "content": "Texto completo em inglês...",
      "level": "C1",
      "theme": "literature",
      "studiedAt": "2026-12-08",
      "interpretation": "Minha interpretação (se eu já tiver escrito).",
      "corrections": "Suas correções sobre a minha interpretação.",
      "cards": []
    }
  ]
}
\`\`\`

Regras:
- "sentence" (obrigatório): a sentença original em inglês, natural e completa.
- "target" (obrigatório): a palavra/expressão-alvo na forma de dicionário (ex.: "give way to").
- "highlight" (recomendado quando a forma na frase é diferente): exatamente como aparece na sentença (ex.: "gave way to"). Usado no destaque e no exercício de lacuna.
- "meaning": significado da expressão NESTE contexto, em português.
- "translation": tradução natural da sentença inteira para o português.
- "nuance": explicação curta de nuances, registro, colocações e diferenças de sinônimos.
- "examples": 2 ou 3 exemplos adicionais curtos em inglês.
- "ipa": pronúncia em IPA da expressão (opcional).
- "level": A2, B1, B2, C1 ou C2.
- "tags": lista curta em minúsculas, com hífens (ex.: "phrasal-verb", "formal").
- "texts" é opcional. Cartões dentro de "texts[].cards" ficam ligados ao texto.
- Uma sentença por cartão; nada de sentenças artificiais ou exageradamente longas.`;export{h as n,p as r,g as t};