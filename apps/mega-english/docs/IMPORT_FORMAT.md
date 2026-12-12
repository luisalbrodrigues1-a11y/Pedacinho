# Formato de importação — Mega English

O app aceita **JSON** (recomendado), **CSV/TSV**, **texto estruturado** e **linhas com `|`**.
Tudo é validado e mostrado numa prévia antes de entrar no banco. A prévia aponta os erros, as
duplicatas (exatas, mesma sentença, mesma expressão ou sentença parecida) e os avisos.
Antes de gravar, o app tira um snapshot automático.

Atalho: em **Mineração → Importar → “Copiar instruções de formato”**, o app copia um prompt
pronto para colar no ChatGPT. O conteúdo é este documento, resumido.

## 1. JSON (recomendado)

Pode vir dentro de um bloco de código do ChatGPT; as cercas ```` ```json ```` são removidas.
A raiz pode ser `{ "cards": [...], "texts": [...] }`, um array de cartões ou um único cartão.

```json
{
  "cards": [
    {
      "sentence": "His anger slowly gave way to sadness.",
      "target": "give way to",
      "highlight": "gave way to",
      "meaning": "dar lugar a, ser substituído por",
      "translation": "A raiva dele aos poucos deu lugar à tristeza.",
      "nuance": "Transição gradual em que uma coisa substitui outra. Comum com emoções.",
      "examples": ["The rain gave way to sunshine.", "Panic gave way to relief."],
      "ipa": "/ɡɪv weɪ tuː/",
      "level": "B2",
      "tags": ["phrasal-verb", "emotions"],
      "source": "Texto: The Lighthouse Keeper",
      "audioUrl": "https://exemplo.com/audio.mp3"
    }
  ],
  "texts": [
    {
      "title": "The Lighthouse Keeper",
      "content": "Texto completo em inglês...",
      "level": "C1",
      "theme": "literature",
      "studiedAt": "2026-12-08",
      "interpretation": "Minha interpretação.",
      "corrections": "Correções do professor.",
      "notes": "Observações livres.",
      "cards": [ { "sentence": "...", "target": "..." } ]
    }
  ]
}
```

| Campo | Obrigatório | Observação |
|---|---|---|
| `sentence` | sim | Sentença original em inglês. |
| `target` | sim | Expressão na forma de dicionário (`give way to`). |
| `highlight` | não | Forma exata na sentença (`gave way to`). Sem ele, o app tenta achar sozinho (flexões, verbos irregulares, `one's`/`someone`, até 2 palavras inseridas). |
| `meaning` | recomendado | Significado **neste contexto**, em português. A falta dele gera aviso, não erro. |
| `translation` | não | Tradução natural da frase inteira. |
| `nuance` | não | Registro, colocações, diferença entre sinônimos. |
| `examples` | não | Lista de strings, ou uma string com um exemplo por linha (ou separados por ` \| `). |
| `ipa` | não | Pronúncia. |
| `level` | não | `A2`, `B1`, `B2`, `C1` ou `C2` (maiúsculas ou minúsculas), ou um número de 1 a 5. |
| `tags` | não | Lista ou string com vírgulas; são normalizadas para minúsculas com hífen. |
| `source` | não | De onde veio a frase. |
| `audioUrl` | não | Somente `http(s)`. Sem áudio, o app usa a voz do dispositivo. |

Os cartões dentro de `texts[].cards` ficam ligados ao texto. Eles aparecem sublinhados no leitor
e recebem o título do texto como `source`.

**Atalho de marcação:** em vez de `highlight`, a sentença pode marcar o alvo com
`**gave way to**`, `[[gave way to]]` ou `{{gave way to}}`. Nesse caso o `target` pode ficar vazio.
Ele é preenchido com o trecho marcado.

Um **backup completo** do app (`"format": "mega-english-backup"`) não entra por aqui. Use
**Ajustes → Backup → Restaurar**.

## 2. CSV / TSV

A primeira linha tem os cabeçalhos. Separador vírgula, ponto e vírgula ou tabulação, detectado
automaticamente. Os cabeçalhos aceitam nomes em inglês ou português, com ou sem acento:

- `sentence` · `sentença` · `frase` · `english` · `front`
- `target` · `expressão` · `palavra` · `word` · `term`
- `highlight` · `forma`
- `meaning` · `significado` · `definição` · `back`
- `translation` · `tradução`
- `nuance` · `notas` · `uso`
- `examples` · `exemplos`
- `ipa` · `pronúncia`
- `level` · `nível` · `cefr`
- `tags`
- `source` · `fonte`
- `audio`

```csv
sentence,target,meaning,level,tags
"The plan fell through at the last minute.",fall through,não se concretizar,B2,phrasal-verb
```

Sem cabeçalho reconhecível, as colunas são lidas na ordem
`sentence, target, meaning, translation, nuance, examples, tags`.

## 3. Texto estruturado

Use blocos de `Chave: valor`. Um bloco novo começa quando `Sentence:` (ou `Title:`, para textos)
aparece de novo, ou numa linha com `---`.

```text
Sentence: The scandal left his reputation in tatters.
Target: in tatters
Meaning: em frangalhos, arruinado
Nuance: Usado para reputação, planos, roupas.
Level: C1
Tags: idiom

Sentence: She went to great lengths to hide the truth.
Target: go to great lengths
Meaning: fazer de tudo, se esforçar muito
```

## 4. Linhas com `|`

Uma linha por cartão: `sentença | expressão | significado | tradução`. Os dois últimos campos
são opcionais.

```text
The bridge gave way under the weight. | give way | ceder, desabar
```

## Duplicatas

| Tipo | Critério | Padrão na prévia |
|---|---|---|
| Exata | mesma sentença e mesma expressão | desmarcado |
| Mesma sentença | mesma frase (outra expressão) | desmarcado — marque se quiser 2 alvos na mesma frase |
| Mesma expressão | mesma expressão, outra frase | marcado, com aviso |
| Parecida | similaridade de trigramas ≥ 75% | marcado, com aviso |

O servidor MCP (`add_cards`) segue a mesma regra: ignora exatas e de mesma sentença, e avisa nas outras.
