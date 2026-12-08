import { describe, expect, it } from 'vitest';
import { buildOrderFtsBody, foldSearchText, orderFtsMatchQuery } from './order-search';

describe('order-search fold / FTS query', () => {
  it('fold bỏ hoa thường, dấu và đ', () => {
    expect(foldSearchText('Đặng Ánh')).toBe('dang anh');
    expect(foldSearchText('đặng ánh')).toBe('dang anh');
    expect(foldSearchText('Dang anh')).toBe('dang anh');
    expect(foldSearchText('  VD20261119-0001  ')).toBe('vd20261119 0001');
  });

  it('MATCH dùng prefix AND trên token đã fold', () => {
    expect(orderFtsMatchQuery('Đặng Ánh')).toBe('dang* anh*');
    expect(orderFtsMatchQuery('dang anh')).toBe('dang* anh*');
    expect(orderFtsMatchQuery('   ')).toBeNull();
    expect(orderFtsMatchQuery('***')).toBeNull();
  });

  it('body gộp tên, mã, SĐT, SP và ghi chú', () => {
    const body = buildOrderFtsBody({
      code: 'VD20261119-0001',
      customerName: 'Đặng Ánh',
      phone: '0901000099',
      productName: 'Vòng hổ phách',
      note: 'Giao sáng',
      internalNote: 'Gọi lại',
      items: [{ productName: 'Thẻ tên Bé An', note: 'Khắc An' }],
    });
    expect(body).toContain('dang anh');
    expect(body).toContain('vd20261119 0001');
    expect(body).toContain('0901000099');
    expect(body).toContain('vong ho phach');
    expect(body).toContain('giao sang');
    expect(body).toContain('goi lai');
    expect(body).toContain('the ten be an');
    expect(body).toContain('khac an');
  });
});
