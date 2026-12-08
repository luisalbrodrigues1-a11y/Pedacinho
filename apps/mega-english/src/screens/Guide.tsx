import { Copy } from 'lucide-react';
import { IMPORT_FORMAT_PROMPT } from '../core/report';
import { BackRow, PageHead } from '../components/ui';
import { copyText } from '../lib/files';
import { useToast } from '../lib/toast';

export default function Guide() {
  const toast = useToast();
  return (
    <div className="main">
      <BackRow fallback="/settings" label="Ajustes" />
      <PageHead title="Guia" sub="Como o Mega English trabalha junto com o seu professor no ChatGPT." />

      <h2 className="section-title">O ciclo</h2>
      <div className="panel panel-pad">
        <ol className="hint" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.75 }}>
          <li>Estude um texto com o ChatGPT. Salve-o em <b>Textos</b> (com sua interpretação e as correções dele).</li>
          <li>
            O professor identifica suas lacunas e devolve as sentenças em JSON — cole as <b>instruções de formato</b> abaixo no início da conversa.
          </li>
          <li>
            Em <b>Mineração → Importar</b>, cole a resposta inteira. O app valida, aponta duplicatas e mostra uma prévia antes de gravar.
          </li>
          <li>Faça a sessão diária em <b>Revisão</b>. O FSRS decide quando cada sentença volta.</li>
          <li>
            Em <b>Progresso</b>, copie o relatório e cole no ChatGPT: ele prepara o próximo texto com o vocabulário que você ainda não consolidou.
          </li>
        </ol>
      </div>

      <h2 className="section-title">
        <span>Formato de importação</span>
        <button
          className="link"
          style={{ color: 'var(--accent-text)' }}
          onClick={async () => toast((await copyText(IMPORT_FORMAT_PROMPT)) ? 'Instruções copiadas.' : 'Não foi possível copiar.')}
        >
          <Copy style={{ width: 14, height: 14, verticalAlign: -2 }} /> Copiar
        </button>
      </h2>
      <pre className="code">{IMPORT_FORMAT_PROMPT}</pre>

      <h2 className="section-title">Instalar no iPhone</h2>
      <div className="panel panel-pad">
        <ol className="hint" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.75 }}>
          <li>Abra o endereço do app no <b>Safari</b>.</li>
          <li>
            Toque em <b>Compartilhar</b> → <b>Adicionar à Tela de Início</b>.
          </li>
          <li>Abra sempre pelo ícone: funciona offline e seus dados ficam protegidos da limpeza automática do Safari.</li>
          <li>
            Para vozes mais naturais: Ajustes do iPhone → Acessibilidade → Conteúdo Falado → Vozes → Inglês → baixe uma voz “Aprimorada”, e escolha-a em Ajustes
            do app.
          </li>
        </ol>
      </div>

      <h2 className="section-title">Atalhos no computador</h2>
      <div className="panel panel-pad">
        <dl className="kv">
          <dt>Revelar resposta</dt>
          <dd>
            <span className="kbd">espaço</span> ou <span className="kbd">enter</span>
          </dd>
          <dt>Again · Hard · Good · Easy</dt>
          <dd>
            <span className="kbd">1</span> <span className="kbd">2</span> <span className="kbd">3</span> <span className="kbd">4</span>
          </dd>
          <dt>Ouvir de novo</dt>
          <dd>
            <span className="kbd">R</span>
          </dd>
          <dt>Desfazer</dt>
          <dd>
            <span className="kbd">Z</span>
          </dd>
        </dl>
      </div>
    </div>
  );
}
