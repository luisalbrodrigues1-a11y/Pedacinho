import { CardEditor } from '../components/CardEditor';
import { BackRow, PageHead } from '../components/ui';
import { navigate } from '../lib/router';

export default function NewCard() {
  return (
    <div className="main">
      <BackRow fallback="/mine" label="Mineração" />
      <PageHead title="Nova sentença" sub="Uma sentença real, uma expressão-alvo, contexto em português." />
      <CardEditor allowAnother onSaved={(c) => c && navigate(`/mine/${c.id}`, { replace: true })} />
    </div>
  );
}
