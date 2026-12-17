'use client'
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main>
      <div className="container">
        <h1>Vi kunne ikke vise siden</h1>
        <button className="primary" onClick={reset}>
          Prøv igen
        </button>
      </div>
    </main>
  )
}
