import { describe, expect, it } from 'vitest';
import { collectMediaUses, extractMediaKeysFromText } from './uses';

describe('nơi dùng ảnh', () => {
  it('trích key từ đường dẫn /media/', () => {
    expect(extractMediaKeysFromText('xem /media/2026/10/a.webp và /media/card/2026/11/b.webp')).toEqual([
      '2026/10/a.webp',
      'card/2026/11/b.webp',
    ]);
    expect(extractMediaKeysFromText('/media/../admin')).toEqual([]);
  });

  it('gom bài, sản phẩm và cài đặt, mỗi nơi một lần', () => {
    const uses = collectMediaUses({
      media: [{ id: 4, key: '2026/10/bia.webp' }],
      posts: [
        {
          id: 3,
          title: 'Nên hỏi gì',
          coverMediaId: 4,
          contentJson: '{"type":"doc","content":[{"type":"image","attrs":{"src":"/media/2026/10/bia.webp"}}]}',
        },
      ],
      products: [{ id: 8, name: 'Vòng tròn', coverMediaId: 4 }],
      album: [{ mediaId: 4, productId: 8, productName: 'Vòng tròn' }],
      logoId: '4',
      faviconId: '',
      ogImageId: '',
    });

    expect(uses['4']).toEqual([
      { href: '/admin/posts/3', label: 'Nên hỏi gì' },
      { href: '/admin/products/8', label: 'Vòng tròn' },
      { href: '/admin/settings', label: 'Logo' },
    ]);
  });

  it('ghi ảnh đại diện của tài khoản', () => {
    const uses = collectMediaUses({
      media: [],
      posts: [],
      products: [],
      album: [],
      logoId: '',
      faviconId: '',
      ogImageId: '',
      avatars: [{ mediaId: 5, userId: 2, name: 'An' }],
    });
    expect(uses['5']).toEqual([{ href: '/admin/users/2', label: 'An' }]);
  });

  it('ghi ảnh đại diện danh mục sản phẩm', () => {
    const uses = collectMediaUses({
      media: [],
      posts: [],
      products: [],
      album: [],
      logoId: '',
      faviconId: '',
      ogImageId: '',
      productCategoryCovers: [{ id: 2, name: 'Vòng charm', coverMediaId: 7 }],
    });
    expect(uses['7']).toEqual([{ href: '/admin/product-categories?edit=2', label: 'Vòng charm' }]);
  });

  it('nhận ảnh gắn trong mô tả danh mục', () => {
    const uses = collectMediaUses({
      media: [{ id: 6, key: '2026/10/dm.webp' }],
      posts: [],
      products: [],
      album: [],
      logoId: '',
      faviconId: '',
      ogImageId: '',
      categories: [{ id: 1, name: 'Cách chọn vòng', description: 'Xem /media/2026/10/dm.webp' }],
    });
    expect(uses['6']).toEqual([{ href: '/admin/categories', label: 'Cách chọn vòng' }]);
  });

  it('khớp cả key card/thumb khi bài nhúng bản card', () => {
    const uses = collectMediaUses({
      media: [{ id: 9, key: 'original/2026/11/a.webp', cardKey: 'card/2026/11/a.webp', thumbKey: 'thumb/2026/11/a.webp' }],
      posts: [
        {
          id: 1,
          title: 'Bài nhúng card',
          coverMediaId: null,
          contentJson: '{"src":"/media/card/2026/11/a.webp"}',
        },
      ],
      products: [],
      album: [],
      logoId: '',
      faviconId: '',
      ogImageId: '',
    });
    expect(uses['9']).toEqual([{ href: '/admin/posts/1', label: 'Bài nhúng card' }]);
  });
});