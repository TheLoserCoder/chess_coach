import { Copy } from 'lucide-react';
import { useState } from 'react';
import { agentText } from './api';

/** What the player gives to another agent so that it can work with the trainer. */
export function AgentPrompt() {
  const [notice, setNotice] = useState('');
  /** Without https a phone gives no clipboard, so the text itself is shown. */
  const [text, setText] = useState('');
  const copy = async (part: 'prompt' | 'all', done: string) => {
    setText('');
    try {
      // The whole guide opens with the prompt: it says what the agent is here for.
      const words = (await Promise.all((part === 'all' ? ['prompt', 'all'] as const : [part]).map(agentText))).join('\n\n---\n\n');
      try {
        await navigator.clipboard.writeText(words);
        setNotice(done);
      } catch {
        setNotice('Скопируйте текст вручную.');
        setText(words);
      }
    } catch (reason) {
      setNotice((reason as Error).message);
    }
  };
  return (
    <section>
      <h3>Другие агенты</h3>
      <p className="muted">Вставьте промпт в чат агента. Он узнает, как подключиться к тренажёру, писать уроки и разбирать партии. Если агент не видит этот компьютер, дайте ему руководство целиком.</p>
      <div className="filters">
        <button onClick={() => copy('prompt', 'Промпт скопирован.')}><Copy size={18} strokeWidth={1.75} />Скопировать промпт</button>
        <button onClick={() => copy('all', 'Руководство скопировано.')}><Copy size={18} strokeWidth={1.75} />Скопировать руководство</button>
      </div>
      <p className="muted" role="status" hidden={!notice}>{notice}</p>
      {text && <textarea aria-label="Текст для агента" readOnly rows={10} value={text} onFocus={(event) => event.target.select()} />}
    </section>
  );
}
