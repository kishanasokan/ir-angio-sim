import { useState } from 'react';
import { CASES } from '../content/cases';
import { CaseList } from './CaseList';
import { CaseScreen } from './CaseScreen';

/** The case suite: the library, or one case. The address keeps the open case, so a link opens it. */
export function Cases({ linked, onBack }: { readonly linked: string; readonly onBack: () => void }) {
  const [id, setId] = useState<string | null>(CASES.some((c) => c.id === linked) ? linked : null);
  const open = (next: string | null) => {
    setId(next);
    try {
      history.replaceState(null, '', next === null ? location.pathname + location.search : `#${next}`);
    } catch {
      // Some frames do not allow it; the case still opens.
    }
  };
  if (id === null)
    return (
      <CaseList
        onPick={open}
        onBack={() => {
          open(null);
          onBack();
        }}
      />
    );
  return <CaseScreen key={id} id={id} onExit={() => open(null)} />;
}
