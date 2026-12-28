import { describe, expect, test } from 'bun:test';
import * as v from './newValidationRules';

describe('text and names', () => {
  test('empty and whitespace-only are rejected', () => {
    expect(v.validateName('')).toBe('Name is required.');
    expect(v.validateName('   \t ')).toBe('Name is required.');
    expect(v.validateText('', { required: false })).toBeNull();
  });
  test('Indian names, initials, regional scripts and punctuation pass', () => {
    for (const n of ['K. V. Ramana', 'లక్ష్మి దేవి', 'रामू', "Sri Sai Traders (Unit-2)", "D'Souza & Sons"]) {
      expect(v.validateName(n)).toBeNull();
    }
  });
  test('HTML, control characters and number-only names', () => {
    expect(v.validateName('<script>x</script>')).toContain('HTML');
    expect(v.validateName('12345')).toContain('letters');
    expect(v.cleanText('a\u0000b\u202Ec ')).toBe('abc');
    expect(v.cleanText('line1\nline2')).toBe('line1\nline2');
    expect(v.validateText('spice < medium')).toBeNull();
    expect(v.validateText('x'.repeat(201))).toContain('200');
  });
});

describe('email, mobile, password, PIN', () => {
  test('email', () => {
    for (const e of ['a@b.co', ' Ravi.K+shop@Mail.Example.IN ', "o'neil@x.org"]) expect(v.validateEmail(e)).toBeNull();
    for (const e of ['', 'abc', 'a@b', 'a b@c.com', 'a..b@c.com', '<a>@b.com', `${'x'.repeat(250)}@b.com`]) {
      expect(v.validateEmail(e)).not.toBeNull();
    }
    expect(v.normalizeEmail('  A@B.COM ')).toBe('a@b.com');
  });
  test('mobile', () => {
    for (const m of ['9876543210', '+91 98765 43210', '09876543210', '91-9876543210']) {
      expect(v.normalizeIndianMobile(m)).toBe('9876543210');
    }
    for (const m of ['0000000000', '12345', '98765abcde', '1234567890', '98765432101']) {
      expect(v.validateMobile(m)).not.toBeNull();
    }
  });
  test('password', () => {
    expect(v.validateNewPassword('short')).toContain('8');
    expect(v.validateNewPassword('        ')).toContain('spaces');
    expect(v.validateNewPassword('a'.repeat(73))).toContain('72');
    expect(v.validateNewPassword('అ'.repeat(25))).toContain('72'); // 75 bytes
    expect(v.validateNewPassword('correct horse')).toBeNull();
    expect(v.validatePasswordConfirmation('a', 'b')).toBe('Passwords do not match.');
  });
  test('PIN', () => {
    expect(v.validatePin('522501')).toBeNull();
    for (const p of ['000000', '52250', '5225011', '52250a', ' ']) expect(v.validatePin(p)).not.toBeNull();
  });
});

describe('business codes', () => {
  test('GSTIN, PAN, FSSAI, IFSC', () => {
    expect(v.validateGstin('37abcde1234f1z5')).toBeNull();
    expect(v.validateGstin('37ABCDE1234F1X5')).not.toBeNull();
    expect(v.validatePan('ABCDE1234F')).toBeNull();
    expect(v.validatePan('ABCD1234F')).not.toBeNull();
    expect(v.validateFssai('10012345678901')).toBeNull();
    expect(v.validateFssai('1001234567890')).not.toBeNull();
    expect(v.validateIfsc('SBIN0001234')).toBeNull();
    expect(v.validateIfsc('SBIN1001234')).not.toBeNull();
    expect(v.validateGstin('', false)).toBeNull();
  });
});

describe('numbers', () => {
  test('prices', () => {
    expect(v.validatePrice('249.50')).toBeNull();
    expect(v.validatePrice('0')).toBe('Price must be greater than zero.');
    expect(v.validatePrice('-5')).toBe('Price must be greater than zero.');
    expect(v.validatePrice('1.999')).toContain('2 decimal');
    for (const bad of ['', 'abc', '12abc', '1e9', 'Infinity', 'NaN']) expect(v.validatePrice(bad)).not.toBeNull();
    expect(v.validatePrice(Number.NaN)).not.toBeNull();
    expect(v.validatePrice('999999999999')).toContain('more than');
  });
  test('counts, weights, percentages', () => {
    expect(v.validateCount('12')).toBeNull();
    expect(v.validateCount('1.5')).toContain('whole');
    expect(v.validateCount('0')).toContain('greater than zero');
    expect(v.validateWeight('0.25')).toBeNull();
    expect(v.validatePercent('101')).not.toBeNull();
    expect(v.validatePercent('-1')).toContain('negative');
    expect(v.validateCharge('0')).toBeNull();
  });
});

describe('dates', () => {
  test('real calendar dates only', () => {
    expect(v.validateDate('2028-02-29')).toBeNull();
    for (const d of ['2026-02-29', '2026-13-01', '01-01-2026', 'soon']) expect(v.validateDate(d)).not.toBeNull();
  });
  test('order', () => {
    expect(v.validateDateOrder('2026-01-10', '2026-01-09', 'start date', 'End date')).toBe('End date cannot be before start date.');
    expect(v.validateDateOrder('2026-01-10', '2026-01-10', 'start date', 'End date')).toBeNull();
  });
});

describe('uploads', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
  const exe = new Uint8Array([0x4d, 0x5a, 0, 0]);
  const base = { allowed: v.UPLOAD_TYPES.image, maxMb: 5 };
  test('accepts a real image', () => {
    expect(v.validateUpload({ ...base, name: 'jar.png', mimeType: 'image/png', bytes: png })).toBeNull();
  });
  test('rejects disguised, empty, oversized and mislabelled files', () => {
    expect(v.validateUpload({ ...base, name: 'a.png', mimeType: 'image/png', bytes: exe })).not.toBeNull();
    expect(v.validateUpload({ ...base, name: 'a.exe', mimeType: 'image/png', bytes: png })).not.toBeNull();
    expect(v.validateUpload({ ...base, name: 'a.jpg', mimeType: 'image/jpeg', bytes: png })).toContain('do not match');
    expect(v.validateUpload({ ...base, size: 0, mimeType: 'image/png' })).toBe('The file is empty.');
    expect(v.validateUpload({ ...base, size: 6 * 1024 * 1024, mimeType: 'image/png' })).toContain('5 MB');
  });
  test('file names lose paths', () => {
    expect(v.safeFileName('../../etc/passwd')).toBe('passwd');
    expect(v.safeFileName('..')).toBe('file');
    expect(v.safeFileName('my jar (1).png')).toBe('my_jar_1_.png');
  });
});

describe('registration schemas use these rules', async () => {
  const s = await import('./index');
  const customer = { fullName: 'K. Ramana', gender: 'Male', mobile: '+91 98765 43210', email: 'a@b.in', password: 'longenough1' };
  const business = {
    companyName: 'Sri Foods', businessType: 'Partnership', businessRegNumber: '', gstin: '', panNumber: 'aabcs1429b',
    yearOfEstablishment: '2018', businessAddress: 'Plot 4, Estate', state: 'Telangana', district: 'Medchal', city: 'Hyderabad',
    pinCode: '500055', manufacturingUnitAddress: 'Shed 2, Estate', contactPersonName: 'K. Narayana', designation: 'Partner', alternateMobile: '',
  };
  test('customer', () => {
    expect(s.customerRegisterSchema.safeParse(customer).success).toBe(true);
    for (const bad of [{ fullName: '   ' }, { fullName: '<b>x</b>' }, { mobile: '0000000000' }, { password: '1234567' }, { email: 'a@b' }]) {
      expect(s.customerRegisterSchema.safeParse({ ...customer, ...bad }).success).toBe(false);
    }
  });
  test('manufacturer business and FSSAI', () => {
    const ok = s.manufacturerBusinessSchema.safeParse(business);
    expect(ok.success && ok.data.panNumber).toBe('AABCS1429B');
    for (const bad of [{ gstin: '123456789012345' }, { pinCode: '000000' }, { yearOfEstablishment: '2999' }]) {
      expect(s.manufacturerBusinessSchema.safeParse({ ...business, ...bad }).success).toBe(false);
    }
    const making = { pickleTypes: ['Mango'], productionCapacity: '500 kg', fssaiNumber: '13624012000481', fssaiExpiryDate: '2099-03-31', packagingTypes: ['Glass jar'], shelfLifeStandards: '', rawMaterialSources: '', hygieneCertifications: '' };
    expect(s.manufacturerManufacturingSchema.safeParse(making).success).toBe(true);
    for (const date of ['2020-01-01', '2099-02-30', 'March']) {
      expect(s.manufacturerManufacturingSchema.safeParse({ ...making, fssaiExpiryDate: date }).success).toBe(false);
    }
  });
});
