import { copy } from '../copy';

export function ConfigProblem({ problems }: { problems: string[] }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-20">
      <h1 className="display text-3xl">{copy.states.configTitle}</h1>
      <p className="mt-2 text-soft">{copy.states.configBody}</p>
      <ul className="panel mt-6 list-disc space-y-1 p-4 pl-8 text-sm">
        {problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <p className="hint mt-4">Copy <code>.env.example</code> to <code>.env.local</code> and fill in the values, then restart.</p>
    </main>
  );
}
