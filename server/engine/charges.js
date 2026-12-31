'use strict';

const { FEE_MODELS } = require('../config');
const { round2 } = require('../utils/math');

/**
 * Calculates realistic Indian brokerage, statutory taxes, and GST for an order.
 */
function calculateCharges({
  category,
  side,
  product = 'CNC',
  grossValue,
  feeModelKey = 'REALISTIC',
}) {
  const model = FEE_MODELS[feeModelKey] || FEE_MODELS.REALISTIC;
  const val = Math.max(0, Number(grossValue) || 0);
  const isBuy = String(side).toUpperCase() === 'BUY';
  const isIntraday = String(product).toUpperCase() === 'MIS';

  let brokerage = 0;
  let stt = 0;
  let exchangeTxn = 0;
  let sebi = 0;
  let stampDuty = 0;
  let gst = 0;
  let fxMarkup = 0;

  if (val > 0 && feeModelKey !== 'ZERO') {
    if (category === 'STOCK' || category === 'ETF') {
      if (isIntraday) {
        brokerage = Math.min(model.stockIntradayBrokerageCap, val * model.stockIntradayBrokeragePct);
        stt = isBuy ? 0 : val * model.sttIntradaySellPct;
        stampDuty = isBuy ? val * model.stampDutyIntradayBuyPct : 0;
      } else {
        brokerage = Math.min(model.stockDeliveryBrokerageCap, val * model.stockDeliveryBrokeragePct);
        stt = val * model.sttDeliveryPct;
        stampDuty = isBuy ? val * model.stampDutyDeliveryBuyPct : 0;
      }
      exchangeTxn = val * model.exchangeTxnPct;
      sebi = val * model.sebiTurnoverPct;
      gst = (brokerage + exchangeTxn + sebi) * model.gstPct;
    } else if (category === 'MUTUAL_FUND') {
      stampDuty = isBuy ? val * model.stampDutyMfBuyPct : 0;
    } else if (category === 'GOLD' || category === 'SILVER') {
      gst = isBuy ? val * model.digitalMetalGstPct : 0;
    } else if (category === 'FNO') {
      brokerage = model.fnoFlatPerOrder;
      stt = isBuy ? 0 : val * model.sttFnoSellPct;
      exchangeTxn = val * model.exchangeTxnPct * 1.5;
      sebi = val * model.sebiTurnoverPct;
      stampDuty = isBuy ? val * 0.00003 : 0;
      gst = (brokerage + exchangeTxn + sebi) * model.gstPct;
    } else if (category === 'US_STOCK') {
      fxMarkup = val * model.usFxMarkupPct;
      gst = fxMarkup * model.gstPct;
    } else if (category === 'BOND' || category === 'SGB') {
      exchangeTxn = val * 0.00001;
      gst = exchangeTxn * model.gstPct;
    }
  }

  const out = {
    brokerage: round2(brokerage),
    stt: round2(stt),
    exchangeTxn: round2(exchangeTxn),
    sebi: round2(sebi),
    stampDuty: round2(stampDuty),
    fxMarkup: round2(fxMarkup),
    gst: round2(gst),
  };
  out.total = round2(
    out.brokerage + out.stt + out.exchangeTxn + out.sebi + out.stampDuty + out.fxMarkup + out.gst
  );
  return out;
}

module.exports = { calculateCharges };
