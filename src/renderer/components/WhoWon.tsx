/** 1.55: two buttons to say who won a game the app missed the end of. */
export function WhoWon({ value, onPick }: { value?: 'win' | 'loss'; onPick: (r: 'win' | 'loss') => void }) {
  return (
    <span className="who-won" role="group" aria-label="Who won?">
      <button className={`btn small ${value === 'win' ? 'on-win' : ''}`} aria-pressed={value === 'win'} onClick={() => onPick('win')}>
        Win
      </button>
      <button className={`btn small ${value === 'loss' ? 'on-loss' : ''}`} aria-pressed={value === 'loss'} onClick={() => onPick('loss')}>
        Loss
      </button>
    </span>
  );
}
