// =====================================================
// Oddinote — the progress node
//
// Requested: a 0 to 100 bar of how much of the project is done, which counts
// on its own the checkboxes of all the task lists. It can be placed several
// times, and each one can count the whole project or only the board it is on
// (with whatever it contains). What it counts and how lives in
// progreso-logica.js (window.OdiProgreso), with its tests.
//
// It doesn't store the number: it computes it when painting, so it is always up to date and
// there is nothing to sync. When it changes, the bar fills sliding and the
// number climbs counting up; on reaching 100 %, confetti.
// =====================================================

// The bar's number counts up to the new one, instead of jumping.
function useNumeroQueCuenta(objetivo) {
  const [mostrado, setMostrado] = React.useState(objetivo);
  const desde = React.useRef(objetivo);
  React.useEffect(() => {
    const inicio = performance.now(), de = desde.current, dura = 650;
    if (de === objetivo) return;
    let raf;
    const paso = (t) => {
      const f = Math.min(1, (t - inicio) / dura);
      const suave = 1 - Math.pow(1 - f, 3);
      const v = Math.round(de + (objetivo - de) * suave);
      setMostrado(v);
      desde.current = v;
      if (f < 1) raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [objetivo]);
  return mostrado;
}

function ProgresoItem({ item, lang, callbacks }) {
  const alcance = item.alcance === 'tablero' ? 'tablero' : 'proyecto';
  const c = callbacks && callbacks.cuentaProgreso
    ? callbacks.cuentaProgreso(alcance)
    : { hechas: 0, total: 0, porcentaje: 0 };
  const pct = c.porcentaje;
  const lleno = c.total > 0 && c.hechas === c.total;
  const numero = useNumeroQueCuenta(pct);
  const cajaRef = React.useRef(null);

  // Confetti the time it reaches 100 %, not every time it is painted at 100.
  const antes = React.useRef(pct);
  React.useEffect(() => {
    if (pct === 100 && antes.current < 100 && c.total > 0) {
      window.odiConfeti && cajaRef.current && window.odiConfeti(cajaRef.current);
      window.playAudioTone && window.playAudioTone('create');
    }
    antes.current = pct;
  }, [pct]);

  const titulo = alcance === 'tablero'
    ? window.t('Progreso de este tablero', 'This board’s progress')
    : window.t('Progreso del proyecto', 'Project progress');
  const pie = c.total
    ? window.t(`${c.hechas} de ${c.total} tareas hechas`, `${c.hechas} of ${c.total} tasks done`)
    : window.t('Todavía no hay tareas: pon una lista de tareas y se contará sola.', 'No tasks yet: add a to-do list and it will be counted.');

  return (
    <div
      ref={cajaRef}
      className={`progreso ${lleno ? 'lleno' : ''} ${c.total ? '' : 'vacio'}`}
      style={{ background: window.nodeBg ? window.nodeBg(item) : 'var(--paper)' }}
    >
      <div className="progreso-cabeza">
        <span className="progreso-titulo">
          <span className="material-symbols-rounded">{lleno ? 'task_alt' : 'donut_large'}</span>
          {titulo}
        </span>
        <span className="progreso-pct">{numero}<small>%</small></span>
      </div>
      <div className="progreso-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct}>
        <div className="progreso-relleno" style={{ width: pct + '%' }}/>
        {/* The 25, 50 and 75 % marks: you see at a glance how far along it is. */}
        <i style={{ left: '25%' }}/><i style={{ left: '50%' }}/><i style={{ left: '75%' }}/>
      </div>
      <div className="progreso-pie">{pie}</div>
    </div>
  );
}

window.ProgresoItem = ProgresoItem;
