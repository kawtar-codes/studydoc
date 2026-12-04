// TEMPORARY preview page: used only to check the design tokens.
function App() {
  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: '48px 24px' }}>
      <h1>Mes documents</h1>
      <p style={{ color: 'var(--color-text-secondary)', marginTop: 8 }}>
        Importez un PDF, puis posez vos questions en français.
      </p>

      <div style={{ display: 'flex', gap: 12, margin: '24px 0' }}>
        <button className="btn btn-primary">Importer un PDF</button>
        <button className="btn btn-secondary">Annuler</button>
      </div>

      <div style={{ display: 'flex', gap: 12 }}>
        <span className="badge badge-ready">Prêt</span>
        <span className="badge badge-indexing">Indexation en cours</span>
        <span className="badge badge-error">Erreur</span>
      </div>

      <h2 style={{ marginTop: 32 }}>Règlement des examens</h2>
      <p style={{ marginTop: 8 }}>
        8 pages · 471 Ko · 4 décembre 2026
      </p>
    </main>
  )
}

export default App
