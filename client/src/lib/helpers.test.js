import {
  fmt,
  fmtCost,
  fmtQty,
  uid,
  today,
  recipeCost,
  calcFullCost,
  parseCSV,
  normalizeToIsoDate,
  formatDateDMY,
  todayDMY,
  isDateInMonth,
  getMonthKeyFromDate,
  calculateCakeGeometry,
  calculateFillingGrams,
  calculateCoveringGrams,
  calibrateCoverageRates,
  isDecorationCategory,
  CURRENCIES,
  getAppCurrency,
  setAppCurrency,
  getCurrencySymbol,
  getExchangeRate,
  convertCurrency,
  formatCurrencyAmount
} from './helpers';

jest.mock('../constants.js', () => ({
  DECORATION_ITEMS: [
    { id: "d3", name: "Fresh Flowers", iid: "i31", qty: 3, label: "Fresh flowers (3 pcs)" }
  ],
  FLAVOR_EXTRAS: {
    "red velvet": [],
    chocolate:    [{ iid: "i20", qty: 0.08 }],
    carrot:       [],
    "fruit cake": [],
    lemon:        [],
    vanilla:      [],
    strawberry:   [],
    banana:       [],
    orange:       []
  },
  DEFAULT_INV: [],
  DEFAULT_RECIPES: [],
  COVERING_EXTRAS: {}
}));

describe('client helpers', () => {
  describe('fmt', () => {
    it('should format numbers to Naira currency', () => {
      expect(fmt(12500)).toBe('₦12,500');
      expect(fmt(0)).toBe('₦0');
      expect(fmt(150.75)).toBe('₦151'); // rounded to nearest int
      expect(fmt(null)).toBe('₦0');
    });
  });

  describe('fmtCost', () => {
    it('should preserve fractional decimals without approximation', () => {
      expect(fmtCost(2.5)).toBe('₦2.50');
      expect(fmtCost(2.55)).toBe('₦2.55');
      expect(fmtCost(0.75)).toBe('₦0.75');
      expect(fmtCost('2.5')).toBe('₦2.50');
      expect(fmtCost('2,5')).toBe('₦2.50');
    });

    it('should format whole integers with commas and no trailing decimals', () => {
      expect(fmtCost(1500)).toBe('₦1,500');
      expect(fmtCost(0)).toBe('₦0');
      expect(fmtCost(null)).toBe('₦0');
    });
  });

  describe('fmtQty', () => {
    it('should cleanly format quantities with decimals without approximation', () => {
      expect(fmtQty(2.5)).toBe(2.5);
      expect(fmtQty('2.5')).toBe(2.5);
      expect(fmtQty('2,5')).toBe(2.5);
      expect(fmtQty(10)).toBe(10);
      expect(fmtQty(0)).toBe(0);
      expect(fmtQty(null)).toBe(0);
    });
  });

  describe('uid', () => {
    it('should generate a string starting with an underscore', () => {
      const id = uid();
      expect(typeof id).toBe('string');
      expect(id.startsWith('_')).toBe(true);
      expect(id.length).toBeGreaterThan(3);
    });

    it('should generate unique values on subsequent calls', () => {
      const id1 = uid();
      const id2 = uid();
      expect(id1).not.toBe(id2);
    });
  });

  describe('today', () => {
    it('should return a date string in YYYY-MM-DD format', () => {
      const dateStr = today();
      expect(dateStr).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe('todayDMY', () => {
    it('should return a date string in DD/MM/YYYY format', () => {
      const dateStr = todayDMY();
      expect(dateStr).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    });
  });

  describe('normalizeToIsoDate', () => {
    it('should convert DD/MM/YYYY to YYYY-MM-DD', () => {
      expect(normalizeToIsoDate('24/08/2026')).toBe('2026-08-24');
      expect(normalizeToIsoDate('5/8/2026')).toBe('2026-08-05');
      expect(normalizeToIsoDate('01-09-2026')).toBe('2026-09-01');
    });

    it('should preserve already valid YYYY-MM-DD strings', () => {
      expect(normalizeToIsoDate('2026-08-24')).toBe('2026-08-24');
    });

    it('should convert Date objects to YYYY-MM-DD', () => {
      const d = new Date(2026, 7, 24); // August 24, 2026
      expect(normalizeToIsoDate(d)).toBe('2026-08-24');
    });

    it('should fallback to today for null or invalid inputs', () => {
      expect(normalizeToIsoDate(null)).toBe(today());
      expect(normalizeToIsoDate('')).toBe(today());
    });
  });

  describe('formatDateDMY', () => {
    it('should convert YYYY-MM-DD to DD/MM/YYYY', () => {
      expect(formatDateDMY('2026-08-24')).toBe('24/08/2026');
      expect(formatDateDMY('2026-01-05')).toBe('05/01/2026');
    });

    it('should normalize and format DD/MM/YYYY', () => {
      expect(formatDateDMY('24/08/2026')).toBe('24/08/2026');
      expect(formatDateDMY('5/8/2026')).toBe('05/08/2026');
      expect(formatDateDMY('5-8-2026')).toBe('05/08/2026');
    });

    it('should convert Date objects to DD/MM/YYYY', () => {
      const d = new Date(2026, 7, 24);
      expect(formatDateDMY(d)).toBe('24/08/2026');
    });

    it('should return empty string for null, undefined, or empty values', () => {
      expect(formatDateDMY(null)).toBe('');
      expect(formatDateDMY(undefined)).toBe('');
      expect(formatDateDMY('')).toBe('');
    });
  });

  describe('isDateInMonth', () => {
    it('should match DD/MM/YYYY against YYYY-MM', () => {
      expect(isDateInMonth('24/08/2026', '2026-08')).toBe(true);
      expect(isDateInMonth('01/09/2026', '2026-08')).toBe(false);
    });

    it('should match YYYY-MM-DD against YYYY-MM', () => {
      expect(isDateInMonth('2026-08-24', '2026-08')).toBe(true);
      expect(isDateInMonth('2026-09-01', '2026-08')).toBe(false);
    });

    it('should return false for empty or missing arguments', () => {
      expect(isDateInMonth(null, '2026-08')).toBe(false);
      expect(isDateInMonth('2026-08-24', '')).toBe(false);
    });
  });

  describe('getMonthKeyFromDate', () => {
    it('should extract YYYY-MM from DD/MM/YYYY', () => {
      expect(getMonthKeyFromDate('24/08/2026')).toBe('2026-08');
    });

    it('should extract YYYY-MM from YYYY-MM-DD', () => {
      expect(getMonthKeyFromDate('2026-08-24')).toBe('2026-08');
    });

    it('should return empty string for falsy input', () => {
      expect(getMonthKeyFromDate('')).toBe('');
      expect(getMonthKeyFromDate(null)).toBe('');
    });
  });

  describe('recipeCost', () => {
    const mockInv = [
      { id: 'i1', cost: 100 },
      { id: 'i2', cost: 200 },
      { id: 'i3', cost: 300 }
    ];

    it('should calculate the total cost of a recipe', () => {
      const mockRecipe = {
        ing: [
          { iid: 'i1', qty: 2.5 },
          { iid: 'i2', qty: 1 }
        ]
      };
      // 2.5 * 100 + 1 * 200 = 250 + 200 = 450
      expect(recipeCost(mockRecipe, mockInv)).toBe(450);
    });

    it('should return 0 if recipe is null/undefined', () => {
      expect(recipeCost(null, mockInv)).toBe(0);
    });

    it('should ignore ingredients not found in the inventory', () => {
      const mockRecipe = {
        ing: [
          { iid: 'i1', qty: 1 },
          { iid: 'non-existent', qty: 10 }
        ]
      };
      expect(recipeCost(mockRecipe, mockInv)).toBe(100);
    });
  });

  describe('calcFullCost', () => {
    const mockInv = [
      { id: 'i1', cost: 100 }, // Flour
      { id: 'i20', cost: 1000 }, // Cocoa Powder
      { id: 'i21', cost: 500 }, // Dark Chocolate (decoration)
      { id: 'i31', cost: 200 } // Flowers (decoration)
    ];

    const mockRecipe = {
      ing: [
        { iid: 'i1', qty: 1 }
      ]
    };

    it('should calculate base recipe cost with default accessory %', () => {
      // Base cost: 1 * 100 = 100
      // Default accessory percentage is 10% if not specified or passed as undefined/falsy
      // So with 10% it's 100 * 1.1 = 110
      expect(calcFullCost(mockRecipe, mockInv, '', [], 10)).toBeCloseTo(110);
    });

    it('should handle flavor extras', () => {
      // flavor: chocolate (uses i20 with qty 0.08 based on constants.js)
      // Base: 100
      // Chocolate extra: 0.08 * 1000 = 80
      // Total before accessory: 180
      // With 10% accessory: 180 * 1.1 = 198
      expect(calcFullCost(mockRecipe, mockInv, 'chocolate', [], 10)).toBeCloseTo(198);
    });

    it('should handle decoration extras (falling back to default accessoryPct of 10 if 0 is passed)', () => {
      // decorationIds: ['d3'] (maps to i31 with qty 3 in DECORATION_ITEMS)
      // Base: 100
      // D3 extra: 3 * 200 = 600
      // Total before accessory: 700
      // Passing 0 triggers fallback to 10% accessory: 700 * 1.1 = 770
      expect(calcFullCost(mockRecipe, mockInv, '', ['d3'], 0)).toBeCloseTo(770);
    });



    it('should return 0 if recipe is null', () => {
      expect(calcFullCost(null, mockInv, '', [], 10)).toBe(0);
    });
  });

  describe('parseCSV', () => {
    it('should parse standard CSV format correctly', () => {
      const csvText = `Name,Category,Unit,Cost,Stock,MinStock
Flour,Dry Goods,kg,1140,50,10
Sugar,Dry Goods,kg,1500,50,10`;

      const result = parseCSV(csvText);
      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('Flour');
      expect(result[0].cat).toBe('Dry Goods');
      expect(result[0].unit).toBe('kg');
      expect(result[0].cost).toBe(1140);
      expect(result[0].stock).toBe(50);
      expect(result[0].minStock).toBe(10);
    });

    it('should parse decimal costs and quantities including comma decimals without approximation', () => {
      const csvText = `Name,Category,Unit,Cost,Stock,MinStock
Flour,Dry Goods,kg,2.5,10.5,2
Vanilla,Flavours,ml,"2,5","5,5",1`;

      const result = parseCSV(csvText);
      expect(result).toHaveLength(2);
      expect(result[0].cost).toBe(2.5);
      expect(result[0].stock).toBe(10.5);
      expect(result[1].cost).toBe(2.5);
      expect(result[1].stock).toBe(5.5);

      const semiText = `Name;Category;Unit;Cost;Stock;MinStock
Cocoa;Dry Goods;kg;2,5;15,5;2`;
      const semiResult = parseCSV(semiText);
      expect(semiResult[0].cost).toBe(2.5);
      expect(semiResult[0].stock).toBe(15.5);
    });

    it('should return empty list if CSV has no data rows', () => {
      const csvText = `Name,Category,Unit,Cost,Stock,MinStock`;
      expect(parseCSV(csvText)).toEqual([]);
    });
  });

  describe('Covering & Filling Coverage Engine (Spec 6 October 2026)', () => {
    const buttercreamRecipe = {
      name: "Buttercream",
      application: "spread",
      fill_rate: 3.00,
      crumb_rate: 1.64,
      cover_rate: 3.263,
      sheet_overhang_in: null
    };

    const fondantRecipe = {
      name: "Fondant",
      application: "rolled",
      fill_rate: null,
      crumb_rate: 0,
      cover_rate: 4.435,
      sheet_overhang_in: 2.4
    };

    const whippedCreamRecipe = {
      name: "Whipped cream",
      application: "spread",
      fill_rate: 1.68,
      crumb_rate: 0,
      cover_rate: 1.344,
      sheet_overhang_in: null
    };

    it('Case 1: 8" 2 layers Round, Buttercream covering -> ~492 g', () => {
      const geo = calculateCakeGeometry(8, 2, "Round");
      const grams = calculateCoveringGrams(buttercreamRecipe, geo);
      expect(Math.round(grams)).toBe(492);
    });

    it('Case 2: 8" 1 layer Round, Buttercream filling + crumb -> ~165 g', () => {
      const geo = calculateCakeGeometry(8, 1, "Round");
      const grams = calculateFillingGrams(buttercreamRecipe, geo);
      expect(Math.round(grams)).toBe(165);
    });

    it('Case 3: 10" 2 layers Round, Buttercream filling + crumb -> ~571 g', () => {
      const geo = calculateCakeGeometry(10, 2, "Round");
      const grams = calculateFillingGrams(buttercreamRecipe, geo);
      expect(Math.round(grams)).toBe(571);
    });

    it('Case 4: 10" 2 layers Round, Fondant covering -> ~1,450 g', () => {
      const geo = calculateCakeGeometry(10, 2, "Round", fondantRecipe.sheet_overhang_in);
      const grams = calculateCoveringGrams(fondantRecipe, geo);
      expect(Math.round(grams)).toBe(1450);
    });

    it('Case 5: 14" 4 layers Round, Fondant covering -> ~3,657 g', () => {
      const geo = calculateCakeGeometry(14, 4, "Round", fondantRecipe.sheet_overhang_in);
      const grams = calculateCoveringGrams(fondantRecipe, geo);
      expect(Math.round(grams)).toBe(3657);
    });

    it('Case 6: 8" 2 layers Round, Whipped cream covering -> ~203 g', () => {
      const geo = calculateCakeGeometry(8, 2, "Round");
      const grams = calculateCoveringGrams(whippedCreamRecipe, geo);
      expect(Math.round(grams)).toBe(203);
    });

    it('Case 7: 12" 2 layers Round, Whipped cream filling -> ~190 g', () => {
      const geo = calculateCakeGeometry(12, 2, "Round");
      const grams = calculateFillingGrams(whippedCreamRecipe, geo);
      expect(Math.round(grams)).toBe(190);
    });

    it('Case 8: 8" 1 layer any recipe between layers -> 0 g', () => {
      const geo = calculateCakeGeometry(8, 1, "Round");
      const gapOnlyGrams = (buttercreamRecipe.fill_rate || 0) * geo.gap_area;
      expect(gapOnlyGrams).toBe(0);
    });

    it('Case 9: Calibration helper matches spec scale and resulting rates', () => {
      // Buttercream, 10", 2 layers, entered total 1,387 g
      const result = calibrateCoverageRates(buttercreamRecipe, {
        sizeInches: 10,
        layerCount: 2,
        shape: "Round",
        enteredGrams: 1387
      });

      expect(result.baseline).toBeCloseTo(1236.8, 1);
      expect(result.scale).toBeCloseTo(1.1214, 3);
      expect(result.fill_rate).toBeCloseTo(3.3642, 3);
      expect(result.crumb_rate).toBeCloseTo(1.8391, 3);
      expect(result.cover_rate).toBeCloseTo(3.6592, 3);
      expect(result.is_calibrated).toBe(true);
    });
  });

  describe('isDecorationCategory', () => {
    it('should return true for Decoration Extras, Decoration, and Decorations categories', () => {
      expect(isDecorationCategory('Decoration Extras')).toBe(true);
      expect(isDecorationCategory('decoration extras')).toBe(true);
      expect(isDecorationCategory('Decorations')).toBe(true);
      expect(isDecorationCategory('Decoration')).toBe(true);
      expect(isDecorationCategory({ cat: 'Decoration Extras', name: 'Pearls' })).toBe(true);
      expect(isDecorationCategory({ category: 'Decorations', name: 'Cake Topper' })).toBe(true);
    });

    it('should return false for non-decoration categories like Dry Goods and Packaging', () => {
      expect(isDecorationCategory('Dry Goods')).toBe(false);
      expect(isDecorationCategory('Dairy and Fats')).toBe(false);
      expect(isDecorationCategory('Board and Packaging')).toBe(false);
      expect(isDecorationCategory({ cat: 'Dry Goods', name: 'Flour' })).toBe(false);
      expect(isDecorationCategory({ cat: 'Dry Goods', name: 'Sugar' })).toBe(false);
      expect(isDecorationCategory({ cat: 'Board and Packaging', name: '10 inch board' })).toBe(false);
    });

    it('should infer Decoration Extras for unassigned categories when name suggests decoration', () => {
      expect(isDecorationCategory('', 'Gold topper')).toBe(true);
      expect(isDecorationCategory({ cat: '', name: 'Fresh flower' })).toBe(true);
      expect(isDecorationCategory({ cat: '', name: 'Silk ribbon' })).toBe(true);
    });
  });

  describe('multi-currency support and conversion', () => {
    afterEach(() => {
      // Always reset back to default NGN currency after each test
      setAppCurrency('NGN', '₦');
    });

    it('contains major world currencies including GBP, USD, EUR, NGN, CAD, AUD, GHS, KES, ZAR', () => {
      expect(Array.isArray(CURRENCIES)).toBe(true);
      const codes = CURRENCIES.map(c => c.code);
      expect(codes).toContain('NGN');
      expect(codes).toContain('GBP');
      expect(codes).toContain('USD');
      expect(codes).toContain('EUR');
      expect(codes).toContain('CAD');
      expect(codes).toContain('AUD');
      expect(codes).toContain('GHS');
      expect(codes).toContain('KES');
      expect(codes).toContain('ZAR');
    });

    it('defaults to NGN with ₦ symbol', () => {
      setAppCurrency('NGN');
      const curr = getAppCurrency();
      expect(curr.code).toBe('NGN');
      expect(curr.symbol).toBe('₦');
      expect(getCurrencySymbol()).toBe('₦');
      expect(fmt(5000)).toBe('₦5,000');
    });

    it('allows changing active currency to British Pounds (£)', () => {
      setAppCurrency('GBP', '£');
      const curr = getAppCurrency();
      expect(curr.code).toBe('GBP');
      expect(curr.symbol).toBe('£');
      expect(getCurrencySymbol()).toBe('£');
      expect(fmt(250)).toBe('£250');
      expect(fmtCost(12.5)).toBe('£12.50');
    });

    it('allows changing active currency to US Dollars ($)', () => {
      setAppCurrency('USD');
      const curr = getAppCurrency();
      expect(curr.code).toBe('USD');
      expect(curr.symbol).toBe('$');
      expect(fmt(120)).toBe('$120');
      expect(fmtCost(4.75)).toBe('$4.75');
    });

    it('resolves symbol by code or custom override', () => {
      expect(getCurrencySymbol('EUR')).toBe('€');
      expect(getCurrencySymbol('GBP')).toBe('£');
      expect(getCurrencySymbol('USD')).toBe('$');
      expect(getCurrencySymbol('GH₵')).toBe('GH₵');
      expect(getCurrencySymbol('CAD')).toBe('CA$');
    });

    it('converts currencies using default benchmark rates', () => {
      // NGN to USD (rate is 1550 NGN per 1 USD)
      const usdFromNgn = convertCurrency(15500, 'NGN', 'USD');
      expect(usdFromNgn).toBeCloseTo(10, 1);

      // USD to GBP (rate is 0.79 GBP per 1 USD)
      const gbpFromUsd = convertCurrency(100, 'USD', 'GBP');
      expect(gbpFromUsd).toBeCloseTo(79, 1);

      // Identity conversion
      expect(convertCurrency(500, 'EUR', 'EUR')).toBe(500);
    });

    it('supports custom conversion rate override', () => {
      // Custom rate of 1 USD = 1500 NGN
      const converted = convertCurrency(15000, 'NGN', 'USD', 1 / 1500);
      expect(converted).toBeCloseTo(10, 2);

      const customGbp = convertCurrency(100, 'USD', 'GBP', 0.82);
      expect(customGbp).toBe(82);
    });

    it('formats currency amounts with symbol and clean decimals', () => {
      expect(formatCurrencyAmount(1250.5, 'USD')).toBe('$1,250.50');
      expect(formatCurrencyAmount(500, 'GBP')).toBe('£500');
      expect(formatCurrencyAmount(0, 'EUR')).toBe('€0');
    });
  });
});
