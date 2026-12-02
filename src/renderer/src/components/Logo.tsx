import { Sparkles } from 'lucide-react'

export function Logo({ size = 34 }: { size?: number }): React.JSX.Element {
  return (
    <div className="logo" style={{ width: size, height: size }}>
      <Sparkles size={Math.round(size * 0.52)} strokeWidth={2.2} />
    </div>
  )
}
