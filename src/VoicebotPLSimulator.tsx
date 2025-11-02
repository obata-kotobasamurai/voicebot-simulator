import React, { useMemo, useState } from "react";

// Voicebot PL Impact Simulator v2.6
// Front-only React component (no backend). Tailwind CSS friendly.
// New in v2.6: AHT is decomposed into Talk / Hold / ACW with individual reduction sliders.
// Costing model: minute-based telephony for BOTH human and AI; AI has additional per-minute cost.
// Revenue model: toggle between per-case (件課金) and per-seat/month (人月課金). G&A as % of revenue.

export default function VoicebotPLSimulator() {
  // ---- Defaults (Updated to match industry benchmarks 2024) ----
  const [grossCalls, setGrossCalls] = useState(100_000); // calls/month

  // AHT decomposition (baseline seconds)
  const [talkSec, setTalkSec] = useState(240);
  const [holdSec, setHoldSec] = useState(30);
  const [acwSec, setAcwSec] = useState(60);

  // Reductions applied only to HUMAN side (scenario)
  const [talkReductionPct, setTalkReductionPct] = useState(0.10); // 10%
  const [holdReductionPct, setHoldReductionPct] = useState(0.20); // 20%
  const [acwReductionPct, setAcwReductionPct] = useState(0.40); // 40%

  // Containment & staffing
  const [baselineContainment, setBaselineContainment] = useState(0.05); // 5%
  const [scenarioContainment, setScenarioContainment] = useState(0.25); // 25%
  const [shrinkage, setShrinkage] = useState(0.25); // 25%
  const [shrinkageDelta, setShrinkageDelta] = useState(-0.03); // improve by 3pt
  const [contractHrsPerFTE, setContractHrsPerFTE] = useState(160); // hours/month

  // Cost & pricing (Updated: National avg ¥1,491/h, rounded to ¥1,500 for conservative planning)
  const [wagePerHour, setWagePerHour] = useState(1500); // JPY/h
  const [benefitsRate, setBenefitsRate] = useState(0.17); // 17% (industry standard 15.2-20%)
  const [telCostPerMin, setTelCostPerMin] = useState(0.9); // JPY/min (applies to both)
  const [aiCostPerMin, setAiCostPerMin] = useState(8.0); // JPY/min (AI only)

  // Indirect labor (SV, Manager, etc.) - Updated to industry standards
  const [svRatio, setSvRatio] = useState(0.075); // 7.5% = 1 SV per 13.3 operators (industry optimal: 1:12-15)
  const [svWageMultiplier, setSvWageMultiplier] = useState(1.8); // SV wage = operator wage × 1.8 (industry range: 1.2-1.9x)
  const [managerPerOperators, setManagerPerOperators] = useState(70); // 1 manager per 70 operators (industry: 1:60-80)
  const [managerWage, setManagerWage] = useState(3500); // JPY/h (annual ~¥5-6M)

  // Pricing modes (Updated: Market rates ¥300-600/call avg ¥400, seat ¥200k-500k avg ¥350k)
  type PricingMode = "per_case" | "per_seat";
  const [pricingMode, setPricingMode] = useState<PricingMode>("per_case");
  const [ratePerCase, setRatePerCase] = useState(400); // revenue per gross call (per-case pricing)
  const [ratePerSeatMonth, setRatePerSeatMonth] = useState(350000); // revenue per required FTE (per-seat/month)
  const [gnaRate, setGnaRate] = useState(0.15); // 15% (industry 12-18%, implied from margin analysis)

  const yen = (n: number) => new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY", maximumFractionDigits: 0 }).format(n || 0);
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const fmt = (n: number) => new Intl.NumberFormat("ja-JP").format(n || 0);
  const fmtDecimal = (n: number) => new Intl.NumberFormat("ja-JP", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n || 0);

  const ahtBaseSec = talkSec + holdSec + acwSec; // used for AI minutes by default

  type Result = {
    name: string;
    grossCalls: number;
    containment: number;
    talkSecHuman: number;
    holdSecHuman: number;
    acwSecHuman: number;
    ahtHumanSec: number;
    ahtAiSec: number;
    humanCalls: number;
    aiCalls: number;
    humanMin: number;
    aiMin: number;
    humanWorkloadHours: number;
    productiveRate: number; // 1 - shrinkage
    prodHrsPerFte: number;
    requiredFte: number;
    // Labor costs breakdown
    operatorLaborCost: number; // direct operator labor
    svFte: number;
    svLaborCost: number;
    managerFte: number;
    managerLaborCost: number;
    totalLaborCost: number; // operator + SV + manager
    humanLaborCost: number; // DEPRECATED: same as totalLaborCost for backward compatibility
    telCost: number;
    aiCost: number;
    cogs: number;
    revenue: number;
    gna: number;
    ebitda: number;
    // unit economics
    costPerCall: number; // COGS / grossCalls
    ebitdaPerCall: number; // EBITDA / grossCalls
    ebitdaPerFte: number; // EBITDA / requiredFte (human)
    // margins
    grossMargin: number; // revenue - cogs
    grossMarginPct: number; // grossMargin / revenue
    ebitdaMarginPct: number; // ebitda / revenue
  };

  function computeScenario(
    name: string,
    containment: number,
    shrinkageAdj = 0,
    reductions: { talk: number; hold: number; acw: number } = { talk: 0, hold: 0, acw: 0 }
  ): Result {
    const humanCalls = grossCalls * (1 - containment);
    const aiCalls = grossCalls * containment;

    const talkHuman = talkSec * (1 - reductions.talk);
    const holdHuman = holdSec * (1 - reductions.hold);
    const acwHuman = acwSec * (1 - reductions.acw);

    const ahtHumanSec = talkHuman + holdHuman + acwHuman;
    const ahtAiSec = ahtBaseSec; // assumption: AI uses baseline structure; tweak here if needed

    const humanMin = (humanCalls * ahtHumanSec) / 60;
    const aiMin = (aiCalls * ahtAiSec) / 60;

    const productiveRate = 1 - Math.max(0, Math.min(1, shrinkage + shrinkageAdj));
    const prodHrsPerFte = contractHrsPerFTE * productiveRate;
    const humanWorkloadHours = humanMin / 60;
    const requiredFteFloat = prodHrsPerFte > 0 ? humanWorkloadHours / prodHrsPerFte : 0;
    const requiredFte = Math.ceil(requiredFteFloat);

    // Labor costs breakdown
    const operatorLaborCost = requiredFte * wagePerHour * contractHrsPerFTE * (1 + benefitsRate);

    const svFte = requiredFte * svRatio;
    const svWage = wagePerHour * svWageMultiplier;
    const svLaborCost = svFte * svWage * contractHrsPerFTE * (1 + benefitsRate);

    const managerFte = requiredFte > 0 ? Math.ceil(requiredFte / managerPerOperators) : 0;
    const managerLaborCost = managerFte * managerWage * contractHrsPerFTE * (1 + benefitsRate);

    const totalLaborCost = operatorLaborCost + svLaborCost + managerLaborCost;
    const humanLaborCost = totalLaborCost; // backward compatibility

    const telCost = (humanMin + aiMin) * telCostPerMin;
    const aiCost = aiMin * aiCostPerMin;

    const cogs = totalLaborCost + telCost + aiCost;

    // Revenue by pricing mode
    const revenue = pricingMode === "per_case"
      ? grossCalls * ratePerCase // AI+Human completed cases
      : requiredFte * ratePerSeatMonth; // 人月課金: human seats/月
    const gna = revenue * gnaRate;
    const ebitda = revenue - cogs - gna;

    // margins
    const grossMargin = revenue - cogs;
    const grossMarginPct = revenue > 0 ? grossMargin / revenue : 0;
    const ebitdaMarginPct = revenue > 0 ? ebitda / revenue : 0;

    const costPerCall = grossCalls > 0 ? cogs / grossCalls : 0;
    const ebitdaPerCall = grossCalls > 0 ? ebitda / grossCalls : 0;
    const ebitdaPerFte = requiredFte > 0 ? ebitda / requiredFte : 0;

    return {
      name,
      grossCalls,
      containment,
      talkSecHuman: talkHuman,
      holdSecHuman: holdHuman,
      acwSecHuman: acwHuman,
      ahtHumanSec,
      ahtAiSec,
      humanCalls,
      aiCalls,
      humanMin,
      aiMin,
      humanWorkloadHours,
      productiveRate,
      prodHrsPerFte,
      requiredFte,
      operatorLaborCost,
      svFte,
      svLaborCost,
      managerFte,
      managerLaborCost,
      totalLaborCost,
      humanLaborCost,
      telCost,
      aiCost,
      cogs,
      revenue,
      gna,
      ebitda,
      costPerCall,
      ebitdaPerCall,
      ebitdaPerFte,
      grossMargin,
      grossMarginPct,
      ebitdaMarginPct,
    };
  }

  const base = useMemo(
    () => computeScenario("Baseline", baselineContainment, 0, { talk: 0, hold: 0, acw: 0 }),
    [grossCalls, talkSec, holdSec, acwSec, baselineContainment, shrinkage, contractHrsPerFTE, wagePerHour, benefitsRate, telCostPerMin, aiCostPerMin, pricingMode, ratePerCase, ratePerSeatMonth, gnaRate, svRatio, svWageMultiplier, managerPerOperators, managerWage]
  );

  const after = useMemo(
    () => computeScenario("Scenario", scenarioContainment, shrinkageDelta, { talk: talkReductionPct, hold: holdReductionPct, acw: acwReductionPct }),
    [grossCalls, talkSec, holdSec, acwSec, scenarioContainment, shrinkageDelta, talkReductionPct, holdReductionPct, acwReductionPct, shrinkage, contractHrsPerFTE, wagePerHour, benefitsRate, telCostPerMin, aiCostPerMin, pricingMode, ratePerCase, ratePerSeatMonth, gnaRate, svRatio, svWageMultiplier, managerPerOperators, managerWage]
  );

  const diff = useMemo(() => ({
    name: "Δ (Scenario − Baseline)",
    requiredFte: after.requiredFte - base.requiredFte,
    svFte: after.svFte - base.svFte,
    managerFte: after.managerFte - base.managerFte,
    operatorLaborCost: after.operatorLaborCost - base.operatorLaborCost,
    svLaborCost: after.svLaborCost - base.svLaborCost,
    managerLaborCost: after.managerLaborCost - base.managerLaborCost,
    totalLaborCost: after.totalLaborCost - base.totalLaborCost,
    humanLaborCost: after.humanLaborCost - base.humanLaborCost,
    telCost: after.telCost - base.telCost,
    aiCost: after.aiCost - base.aiCost,
    cogs: after.cogs - base.cogs,
    revenue: after.revenue - base.revenue,
    gna: after.gna - base.gna,
    ebitda: after.ebitda - base.ebitda,
    costPerCall: after.costPerCall - base.costPerCall,
    ebitdaPerCall: after.ebitdaPerCall - base.ebitdaPerCall,
    ebitdaPerFte: after.ebitdaPerFte - base.ebitdaPerFte,
    grossMargin: after.grossMargin - base.grossMargin,
    grossMarginPct: after.grossMarginPct - base.grossMarginPct, // pp
    ebitdaMarginPct: after.ebitdaMarginPct - base.ebitdaMarginPct, // pp
  }), [base, after]);

  // Budget constraint check
  type BudgetAlert = { type: "error" | "warning"; scenario: string; message: string; details: string };

  const budgetAlerts = useMemo(() => {
    const alerts: BudgetAlert[] = [];

    // Check for both baseline and scenario (件課金モードのみ)
    [base, after].forEach((result) => {
      if (pricingMode !== "per_case") return;

      const budgetPerCall = ratePerCase; // 販売価格
      const totalCostPerCall = result.costPerCall + (result.gna / result.grossCalls);
      const marginPerCall = budgetPerCall - totalCostPerCall;
      const marginPct = budgetPerCall > 0 ? (marginPerCall / budgetPerCall) : 0;

      // 警告条件
      if (marginPct < 0) {
        alerts.push({
          type: "error",
          scenario: result.name,
          message: "赤字です：予算内で運用不可能",
          details: `予算 ${yen(budgetPerCall)}/件 に対してコスト ${yen(totalCostPerCall)}/件（マージン: ${yen(marginPerCall)}/件, ${pct(marginPct)}）`
        });
      } else if (marginPct < 0.10) {
        alerts.push({
          type: "warning",
          scenario: result.name,
          message: "利益率が低すぎます",
          details: `予算 ${yen(budgetPerCall)}/件、マージン ${yen(marginPerCall)}/件 (${pct(marginPct)}) ← 推奨10%以上`
        });
      } else if (marginPct > 0.90) {
        alerts.push({
          type: "warning",
          scenario: result.name,
          message: "価格設定が高すぎる可能性があります",
          details: `予算 ${yen(budgetPerCall)}/件、マージン ${yen(marginPerCall)}/件 (${pct(marginPct)}) ← 市場競争力を要確認`
        });
      }
    });

    return alerts;
  }, [base, after, pricingMode, ratePerCase, yen, pct]);

  return (
    <div className="mx-auto max-w-7xl p-6 space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">Voicebot PL Impact Simulator v2.7</h1>
        <p className="text-sm text-gray-600">AHT を Talk / Hold / ACW に分解。人間の通話時間 = AIの通話時間(分単価コスト)を適用し、Containment分はAIへコンバート。間接部門(SV/Manager)のコストも含めた詳細なP/L分析。</p>
      </header>

      {/* Controls */}
      <section className="grid grid-cols-1 gap-6">
        <Card title="需要">
          <NumberRow label="月間入電 (件)" value={grossCalls} setValue={setGrossCalls} min={0} step={1000} />
        </Card>

        <Card title="AHT内訳(秒/件)">
          <NumberRow label="Talk (基準)" value={talkSec} setValue={setTalkSec} min={0} step={5} />
          <NumberRow label="Hold (基準)" value={holdSec} setValue={setHoldSec} min={0} step={1} />
          <NumberRow label="ACW (基準)" value={acwSec} setValue={setAcwSec} min={0} step={5} />
          <div className="mt-1 text-xs text-gray-600">AHT基準 合計: <strong className="tabular-nums">{fmt(ahtBaseSec)}</strong> 秒</div>
        </Card>

        <Card title="削減レバー(人のみ適用)">
          <SliderRow label="Talk 削減率" value={talkReductionPct} setValue={setTalkReductionPct} min={0} max={0.5} step={0.01} fmt={pct} />
          <SliderRow label="Hold 削減率" value={holdReductionPct} setValue={setHoldReductionPct} min={0} max={0.5} step={0.01} fmt={pct} />
          <SliderRow label="ACW 削減率" value={acwReductionPct} setValue={setAcwReductionPct} min={0} max={0.8} step={0.01} fmt={pct} />
        </Card>

        <Card title="Containment & 稼働">
          <SliderRow label="Baseline Containment" value={baselineContainment} setValue={setBaselineContainment} min={0} max={1} step={0.01} fmt={pct} />
          <SliderRow label="Scenario Containment" value={scenarioContainment} setValue={setScenarioContainment} min={0} max={1} step={0.01} fmt={pct} />
          <SliderRow label="Shrinkage (Baseline)" value={shrinkage} setValue={setShrinkage} min={0} max={0.6} step={0.01} fmt={pct} />
          <SliderRow label="Shrinkage 変化 (Scenario)" value={shrinkageDelta} setValue={setShrinkageDelta} min={-0.2} max={0.2} step={0.005} fmt={(v)=>`${(v*100).toFixed(1)}pt`} />
          <NumberRow label="契約時間/FTE (h/月)" value={contractHrsPerFTE} setValue={setContractHrsPerFTE} min={80} step={1} />
        </Card>

        <Card title="コスト & 単価 / 課金モデル">
          <div className="flex items-center gap-3">
            <label className="text-sm text-gray-700">課金モデル</label>
            <div className="flex items-center gap-4 text-sm">
              <label className="flex items-center gap-1">
                <input type="radio" name="pricing" checked={pricingMode === 'per_case'} onChange={() => setPricingMode('per_case')} />
                <span>件課金</span>
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="pricing" checked={pricingMode === 'per_seat'} onChange={() => setPricingMode('per_seat')} />
                <span>人月課金</span>
              </label>
            </div>
          </div>

          <NumberRow label="時給 (円/h)" value={wagePerHour} setValue={setWagePerHour} min={0} step={50} />
          <SliderRow label="福利率" value={benefitsRate} setValue={setBenefitsRate} min={0} max={0.5} step={0.005} fmt={pct} />
          <NumberRow label="電話コスト (円/分)" value={telCostPerMin} setValue={setTelCostPerMin} min={0} step={0.1} />
          <NumberRow label="AIコスト (円/分)" value={aiCostPerMin} setValue={setAiCostPerMin} min={0} step={0.5} />

          {pricingMode === 'per_case' ? (
            <NumberRow label="単価/件 (円)" value={ratePerCase} setValue={setRatePerCase} min={0} step={10} />
          ) : (
            <NumberRow label="単価/席・月 (円)" value={ratePerSeatMonth} setValue={setRatePerSeatMonth} min={0} step={1000} />
          )}

          <SliderRow label="G&A率" value={gnaRate} setValue={setGnaRate} min={0} max={0.3} step={0.005} fmt={pct} />
        </Card>

        <Card title="間接部門">
          <SliderRow label="SV比率" value={svRatio} setValue={setSvRatio} min={0} max={0.3} step={0.01} fmt={pct} />
          <SliderRow label="SV時給倍率" value={svWageMultiplier} setValue={setSvWageMultiplier} min={1.0} max={3.0} step={0.1} fmt={(v)=>`${v.toFixed(1)}x`} />
          <NumberRow label="Manager配置 (OP何人に1人)" value={managerPerOperators} setValue={setManagerPerOperators} min={10} step={5} />
          <NumberRow label="Manager時給 (円/h)" value={managerWage} setValue={setManagerWage} min={0} step={100} />
        </Card>
      </section>

      {/* Budget Alerts */}
      {budgetAlerts.length > 0 && (
        <section className="space-y-3">
          {budgetAlerts.map((alert, idx) => (
            <AlertBanner key={idx} alert={alert} />
          ))}
        </section>
      )}

      {/* KPI Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <KPICard title="Required FTE" base={base.requiredFte} after={after.requiredFte} fmtVal={(v)=>fmt(v)} />
        <KPICard title="COGS (月間)" base={base.cogs} after={after.cogs} fmtVal={yen} />
        <KPICard title="EBITDA (月間)" base={base.ebitda} after={after.ebitda} fmtVal={yen} positiveIsGood />
        <KPICard title="Gross Margin (月間)" base={base.grossMargin} after={after.grossMargin} fmtVal={yen} positiveIsGood />
        <KPICard title="Gross Margin %" base={base.grossMarginPct} after={after.grossMarginPct} fmtVal={(v)=>pct(v)} positiveIsGood />
        <KPICard title="EBITDA Margin %" base={base.ebitdaMarginPct} after={after.ebitdaMarginPct} fmtVal={(v)=>pct(v)} positiveIsGood />
        <KPICard title="EBITDA / Call" base={base.ebitdaPerCall} after={after.ebitdaPerCall} fmtVal={yen} positiveIsGood />
        <KPICard title="Cost / Call" base={base.costPerCall} after={after.costPerCall} fmtVal={yen} />
        <KPICard title="EBITDA / FTE" base={base.ebitdaPerFte} after={after.ebitdaPerFte} fmtVal={yen} positiveIsGood />
      </section>

      {/* Breakdown Tables */}
      <section className="grid grid-cols-1 gap-6">
        <MiniTable title="Baseline" rows={[
          ["Gross Calls", fmt(base.grossCalls)],
          ["Containment", pct(base.containment)],
          ["Talk(H) sec", fmt(base.talkSecHuman)],
          ["Hold(H) sec", fmt(base.holdSecHuman)],
          ["ACW(H) sec", fmt(base.acwSecHuman)],
          ["AHT Human", fmt(base.ahtHumanSec) + " 秒"],
          ["AHT AI", fmt(base.ahtAiSec) + " 秒"],
          ["Human Calls", fmt(base.humanCalls)],
          ["AI Calls", fmt(base.aiCalls)],
          ["Human Minutes", fmt(base.humanMin)],
          ["AI Minutes", fmt(base.aiMin)],
          ["Productive Rate", pct(base.productiveRate)],
          ["Prod.Hours/FTE", fmt(base.prodHrsPerFte)],
          ["必要FTE (OP)", fmt(base.requiredFte)],
          ["SV FTE", fmtDecimal(base.svFte)],
          ["Manager FTE", fmt(base.managerFte)],
          ["OP人件費", yen(base.operatorLaborCost)],
          ["SV人件費", yen(base.svLaborCost)],
          ["Manager人件費", yen(base.managerLaborCost)],
          ["人件費合計", yen(base.totalLaborCost)],
          ["Tel Cost", yen(base.telCost)],
          ["AI Cost", yen(base.aiCost)],
          ["COGS", yen(base.cogs)],
          ["Revenue", yen(base.revenue)],
          ["G&A", yen(base.gna)],
          ["EBITDA", yen(base.ebitda)],
        ]} />
        <MiniTable title="Scenario" rows={[
          ["Gross Calls", fmt(after.grossCalls)],
          ["Containment", pct(after.containment)],
          ["Talk(H) sec", fmt(after.talkSecHuman)],
          ["Hold(H) sec", fmt(after.holdSecHuman)],
          ["ACW(H) sec", fmt(after.acwSecHuman)],
          ["AHT Human", fmt(after.ahtHumanSec) + " 秒"],
          ["AHT AI", fmt(after.ahtAiSec) + " 秒"],
          ["Human Calls", fmt(after.humanCalls)],
          ["AI Calls", fmt(after.aiCalls)],
          ["Human Minutes", fmt(after.humanMin)],
          ["AI Minutes", fmt(after.aiMin)],
          ["Productive Rate", pct(after.productiveRate)],
          ["Prod.Hours/FTE", fmt(after.prodHrsPerFte)],
          ["必要FTE (OP)", fmt(after.requiredFte)],
          ["SV FTE", fmtDecimal(after.svFte)],
          ["Manager FTE", fmt(after.managerFte)],
          ["OP人件費", yen(after.operatorLaborCost)],
          ["SV人件費", yen(after.svLaborCost)],
          ["Manager人件費", yen(after.managerLaborCost)],
          ["人件費合計", yen(after.totalLaborCost)],
          ["Tel Cost", yen(after.telCost)],
          ["AI Cost", yen(after.aiCost)],
          ["COGS", yen(after.cogs)],
          ["Revenue", yen(after.revenue)],
          ["G&A", yen(after.gna)],
          ["EBITDA", yen(after.ebitda)],
        ]} />
        <MiniTable title="Δ (Scenario − Baseline)" rows={[
          ["必要FTE (OP)", fmt(diff.requiredFte)],
          ["SV FTE", fmtDecimal(diff.svFte)],
          ["Manager FTE", fmt(diff.managerFte)],
          ["OP人件費", yen(diff.operatorLaborCost)],
          ["SV人件費", yen(diff.svLaborCost)],
          ["Manager人件費", yen(diff.managerLaborCost)],
          ["人件費合計", yen(diff.totalLaborCost)],
          ["Tel Cost", yen(diff.telCost)],
          ["AI Cost", yen(diff.aiCost)],
          ["COGS", yen(diff.cogs)],
          ["Revenue", yen(diff.revenue)],
          ["G&A", yen(diff.gna)],
          ["EBITDA", yen(diff.ebitda)],
          ["Gross Margin", yen(diff.grossMargin)],
          ["Gross Margin % (pp)", `${(diff.grossMarginPct*100).toFixed(1)}pt`],
          ["EBITDA Margin % (pp)", `${(diff.ebitdaMarginPct*100).toFixed(1)}pt`],
          ["Cost / Call", yen(diff.costPerCall)],
          ["EBITDA / Call", yen(diff.ebitdaPerCall)],
          ["EBITDA / FTE", yen(diff.ebitdaPerFte)],
        ]} />
      </section>

      <footer className="text-xs text-gray-500">
        <p>注:AI Minutes は <em>Gross Calls × Containment × (Talk+Hold+ACW)</em> で算出。Human Minutes は各削減率適用後の合計で算出。電話コストは人+AIの合算分に適用、AIコストはAI Minutesにのみ適用。</p>
        <p className="mt-2">人件費は直接オペレーター + SV（スーパーバイザー） + Manager の3階層で構成。SV比率・時給倍率、Manager配置比率を調整可能。</p>
      </footer>
    </div>
  );
}

// --- UI Subcomponents ---
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-3 text-sm font-semibold text-gray-700">{title}</div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function NumberRow({ label, value, setValue, min, step = 1 }: { label: string; value: number; setValue: (v: number) => void; min?: number; step?: number; }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <label className="text-sm text-gray-700">{label}</label>
      <input
        type="number"
        value={value}
        min={min}
        step={step}
        onChange={(e) => setValue(Number(e.target.value))}
        className="w-44 rounded-lg border border-gray-300 px-3 py-1.5 text-right text-sm"
      />
    </div>
  );
}

function SliderRow({ label, value, setValue, min, max, step = 0.01, fmt = (v:number)=>v.toFixed(2) }: { label: string; value: number; setValue: (v:number)=>void; min: number; max: number; step?: number; fmt?: (v:number)=>string; }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="text-sm text-gray-700">{label}</label>
        <span className="text-sm tabular-nums text-gray-600">{fmt(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => setValue(Number(e.target.value))}
        className="w-full"
      />
    </div>
  );
}

function KPICard({ title, base, after, fmtVal, positiveIsGood = false }: { title: string; base: number; after: number; fmtVal: (n:number)=>string; positiveIsGood?: boolean; }) {
  const delta = after - base;
  const good = positiveIsGood ? delta >= 0 : delta <= 0; // by default, lower is better (e.g., COGS)
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="text-sm text-gray-600">{title}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{fmtVal(after)}</div>
      <div className={`mt-1 text-xs tabular-nums ${good ? "text-emerald-600" : "text-rose-600"}`}>
        {delta >= 0 ? "+" : ""}{fmtVal(delta)} vs Base ({fmtVal(base)})
      </div>
    </div>
  );
}

function MiniTable({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-2 text-sm font-semibold text-gray-700">{title}</div>
      <div className="divide-y text-sm">
        {rows.map(([k, v], i) => (
          <div key={i} className="flex items-center justify-between py-1.5">
            <span className="text-gray-600">{k}</span>
            <span className="tabular-nums">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AlertBanner({ alert }: { alert: { type: "error" | "warning"; scenario: string; message: string; details: string } }) {
  const bgColor = alert.type === "error" ? "bg-rose-50 border-rose-300" : "bg-amber-50 border-amber-300";
  const textColor = alert.type === "error" ? "text-rose-800" : "text-amber-800";
  const iconColor = alert.type === "error" ? "text-rose-600" : "text-amber-600";
  const icon = alert.type === "error" ? "⛔" : "⚠️";

  return (
    <div className={`rounded-xl border-2 ${bgColor} p-4`}>
      <div className="flex items-start gap-3">
        <span className={`text-2xl ${iconColor}`}>{icon}</span>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className={`font-semibold ${textColor}`}>{alert.message}</span>
            <span className="text-xs font-medium text-gray-600 bg-white px-2 py-0.5 rounded-full border border-gray-300">
              {alert.scenario}
            </span>
          </div>
          <div className={`mt-1 text-sm ${textColor}`}>{alert.details}</div>
        </div>
      </div>
    </div>
  );
}
