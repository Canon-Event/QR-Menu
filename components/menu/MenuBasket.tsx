'use client'

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

function useBasketState() {
  const [cart, setCart] = useState<Record<string, number>>({})
  return useMemo(() => ({
    cart,
    change(id: string, delta: number) {
      setCart(current => {
        const next = { ...current }
        const quantity = Math.max(0, Math.min(99, (next[id] || 0) + delta))
        if (quantity) next[id] = quantity
        else delete next[id]
        return next
      })
    },
  }), [cart])
}

const MenuBasket = createContext<ReturnType<typeof useBasketState> | null>(null)
export function MenuBasketProvider({ children }: { children: ReactNode }) {
  return <MenuBasket.Provider value={useBasketState()}>{children}</MenuBasket.Provider>
}

export function useCheckoutBasket() {
  const shared = useContext(MenuBasket)
  const local = useBasketState()
  return { ...(shared || local), inline: Boolean(shared) }
}

export function DishQuantity({ id, name, available }: { id: string; name: string; available: boolean }) {
  const basket = useContext(MenuBasket)
  if (!available) return <span className="printed-sold-out">Sold out</span>
  if (!basket) return null
  const quantity = basket.cart[id] || 0
  return <div className="printed-quantity" role="group" aria-label={name + ' quantity'}>
    {quantity > 0 && <><button type="button" aria-label={'Remove one ' + name} onClick={() => basket.change(id, -1)}>−</button><output aria-live="polite">{quantity}</output></>}
    <button type="button" aria-label={'Add one ' + name} disabled={quantity >= 99} onClick={() => basket.change(id, 1)}>{quantity ? '+' : 'Add'}</button>
  </div>
}
