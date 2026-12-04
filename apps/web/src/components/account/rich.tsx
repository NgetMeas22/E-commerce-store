import { Fragment, type ReactNode } from 'react';

/**
 * Fill `{name}` placeholders in a translated sentence with React nodes (bold text, links, buttons), so
 * word order can differ between Khmer and English. Call `t(key)` without vars to get the template.
 *
 *   rich(t('cart.freeShippingAway'), { amount: <strong>{price}</strong> })
 */
export function rich(template: string, slots: Record<string, ReactNode>): ReactNode {
  return template.split(/(\{\w+\})/g).map((part, i) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    return <Fragment key={i}>{name && name in slots ? slots[name] : part}</Fragment>;
  });
}
