import './BoxBar.css'

// How often the cards of each box come back (services/leitner.js)
const BOX_HINT = ['chaque jour', 'tous les 2 j', 'tous les 4 j', 'tous les 8 j', 'tous les 16 j']

// The 5 Leitner boxes side by side, with how many cards each holds.
// The bar's height shows the share of cards in that box.
export default function BoxBar({ perBox }) {
  const total = perBox.reduce((a, b) => a + b, 0)
  return (
    <ol className="box-bar" aria-label="Répartition des fiches par boîte">
      {perBox.map((count, index) => (
        <li key={index} className="box-bar-item">
          <span className="box-bar-track" aria-hidden="true">
            <span
              className="box-bar-fill"
              style={{ height: `${count && total ? Math.max(6, (count / total) * 100) : 0}%` }}
            />
          </span>
          <span className="box-bar-count">{count}</span>
          <span className="box-bar-label">Boîte {index + 1}</span>
          <span className="box-bar-hint">{BOX_HINT[index]}</span>
        </li>
      ))}
    </ol>
  )
}
