export default function Odometer({ value }) {
  const safe = Math.max(0, Number(value || 0));
  const intPart = Math.floor(safe);
  const hasHalf = safe - intPart > 0.001;
  const digits = String(intPart).padStart(3, "0").split("");

  return (
    <div className="odometer-digits" aria-label={`Total salle : ${safe} points`}>
      {digits.map((d, i) => (
        <span key={`${digits.length}-${i}`} className="odo-cell">
          {d}
        </span>
      ))}
      {hasHalf && <span className="odo-cell odo-half">,5</span>}
    </div>
  );
}
