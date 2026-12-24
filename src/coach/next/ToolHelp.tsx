import korean from 'virtual:stvorhy-tool-help'
import { title, tr } from '../tools/catalog.ts'
import { instructions, usageKeys } from './usage.ts'
import { RequirementText } from './Discovery.tsx'

const step = (key: string) => tr(korean[key], ...instructions[key])

export function ToolHelp({ id }: { id: string }) {
  const [main, ...related] = usageKeys(id)
  return (
    <>
      <div className="tool-help-meta">
        <b>{main}</b>
        <RequirementText id={main} />
      </div>
      <p data-guide={main}>{step(main)}</p>
      {related.map((k) => (
        <details key={k}>
          <summary>
            {k} · {title(k)}
          </summary>
          <p data-guide={k}>{step(k)}</p>
        </details>
      ))}
    </>
  )
}
