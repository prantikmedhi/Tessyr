interface MetricCardProps {
  label: string;
  value: number;
  hint: string;
}

export function MetricCard({ label, value, hint }: MetricCardProps): React.JSX.Element {
  return <section className="metric-card" aria-label={label}>
    <p className="metric-label">{label}</p>
    <strong>{value}</strong>
    <p>{hint}</p>
  </section>;
}
