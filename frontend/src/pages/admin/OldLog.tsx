import { useAudit } from '../../api/hooks';
import { dateShort, pct } from '../../lib/format';
import { TIER_LABEL } from '@shared/labels';
import { ErrorBox, Loading } from '../../components/ui';

export default function OldLog() {
  const q = useAudit();
  const a = q.data;
  const top = a?.tiers.find((t) => t.tier === 'A');
  const none = a?.tiers.find((t) => t.tier === 'N');
  return (
    <div className="stack loose">
      <div>
        <h1>What the old visit log can tell us</h1>
        <p className="muted">
          {a ? `${a.totalVisits.toLocaleString('en-IN')} visits logged between ${dateShort(a.period.from)} and ${dateShort(a.period.to)}.` : ''} Every number below is computed from the log you supplied. A flag means “this entry cannot be relied on”, not “this BDM lied”.
        </p>
      </div>

      {q.isPending && <Loading rows={4} />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}

      {a && top && none && (
        <>
          <section className="card stack">
            <div>
              <h2>Visit time does not follow the money</h2>
              <p className="muted small">
                Each tier’s share of billing against its share of visits. Top accounts are {top.outlets} shops making {pct(top.valueShare)} of billing; they got {pct(top.visitShare)} of visits.
              </p>
            </div>
            <div className="vs tiers">
              {a.tiers.map((t) => (
                <div key={t.tier} style={{ display: 'contents' }}>
                  <div>
                    <span className="strong">{TIER_LABEL[t.tier]}</span>
                    <br />
                    <span className="muted small">{t.outlets} shops</span>
                  </div>
                  <div className="stack tight">
                    <div className="row gap-sm">
                      <div className="track grow"><i className="value" style={{ width: `${t.valueShare * 100}%` }} /></div>
                      <span className="small num" style={{ width: 90 }}>{pct(t.valueShare)} of billing</span>
                    </div>
                    <div className="row gap-sm">
                      <div className="track grow"><i className="visits" style={{ width: `${t.visitShare * 100}%` }} /></div>
                      <span className="small num" style={{ width: 90 }}>{pct(t.visitShare)} of visits</span>
                    </div>
                  </div>
                  <div className="right num per">
                    <span className="strong">{t.visitsPerOutlet.toFixed(1)}</span>
                    <br />
                    <span className="muted small">visits per shop</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="row gap-sm small muted">
              <span className="badge" style={{ background: 'var(--ink)', color: '#fff' }}>■</span> billing
              <span className="badge" style={{ background: '#4c8dff', color: '#fff' }}>■</span> visits
            </div>
            <p className="banner">
              A top account averaged <span className="strong">{top.visitsPerOutlet.toFixed(1)}</span> visits in three months. A shop that has not bought anything in six months averaged <span className="strong">{none.visitsPerOutlet.toFixed(1)}</span>. Effort is spread evenly when it should be concentrated.
            </p>
          </section>

          {a.twins.length > 0 && (
            <section className="card stack">
              <div>
                <h2>The same shop entered twice</h2>
                <p className="muted small">
                  {a.twins.length} pairs of outlet records have the same owner at the exact same spot. That is why “which outlet was the BDM in” has no answer: very often it is one counter with two records. It also explains where billing and visits part ways. Merge each pair in your outlet master.
                </p>
              </div>
              <div className="table-wrap">
                <table className="t">
                  <thead>
                    <tr>
                      <th>Owner and town</th>
                      <th>Record that bills</th>
                      <th>Its twin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.twins.map((t) => (
                      <tr key={t.a.id + t.b.id}>
                        <td>
                          <span className="strong">{t.owner ?? 'Owner not recorded'}</span>
                          <br />
                          <span className="muted small">{t.town}</span>
                        </td>
                        {[t.a, t.b].map((r) => (
                          <td key={r.id}>
                            {r.name} <span className="muted small">{r.id}</span>
                            <br />
                            <span className="small num">{r.units} units billed · {r.loggedVisits} visits logged</span>
                            {r.units === 0 && r.loggedVisits >= 8 && <span className="badge warn" style={{ marginLeft: 6 }}>Visits, no billing</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="card">
            <h2>Where the log cannot be relied on</h2>
            <div className="divide">
              {a.findings.filter((f) => f.id !== 'effort_vs_value').map((f) => (
                <div key={f.id} className={`finding ${f.severity}`}>
                  <div>
                    <div className="count num">{f.count.toLocaleString('en-IN')}</div>
                    <div className="of">{f.of ? `of ${f.of.toLocaleString('en-IN')} (${pct(f.count / f.of)})` : ''}</div>
                  </div>
                  <div>
                    <h3>{f.title}</h3>
                    <p className="small muted">{f.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 style={{ marginBottom: 4 }}>Entries that cannot be relied on, by BDM</h2>
            <p className="muted small" style={{ marginBottom: 8 }}>
              Entries with at least one of: Sunday, odd hours, duplicate, closed-but-timed, or impossible travel. A high share is a reason to ask, not a verdict.
            </p>
            <div className="table-wrap">
              <table className="t">
                <thead>
                  <tr>
                    <th>BDM</th>
                    <th className="r">Visits logged</th>
                    <th className="r">Flagged</th>
                    <th style={{ width: '40%' }}>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {[...a.perBdm].sort((x, y) => y.flaggedShare - x.flaggedShare).map((b) => (
                    <tr key={b.bdmId}>
                      <td className="strong">{b.name}</td>
                      <td className="r num">{b.visits}</td>
                      <td className="r num">{b.flagged}</td>
                      <td>
                        <div className="row gap-sm">
                          <div className="track grow vs" style={{ display: 'block' }}>
                            <div className="track"><i className="value" style={{ width: `${b.flaggedShare * 100}%` }} /></div>
                          </div>
                          <span className="num small" style={{ width: 40 }}>{pct(b.flaggedShare)}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card stack tight">
            <h2>How to read this</h2>
            <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
              <li>Tiers are by six-month billing: A is the shops that make the first 60% of value, B the next 30%, C the rest, and “No billing” shops that bought nothing in six months.</li>
              <li>Billing is what shops bought from us, not what they sold. There is no retail data in the files.</li>
              <li>Travel checks use straight-line distance between the shop pins and assume 40 km/h in town, which is generous. Shops without a pin are skipped.</li>
              <li>A visit to a shop that has not billed can be right (winning it back). The point is that nothing in the log says which ones were.</li>
              <li>Nothing here proves a visit did or did not happen. That is what check-in evidence in Beat is for.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
