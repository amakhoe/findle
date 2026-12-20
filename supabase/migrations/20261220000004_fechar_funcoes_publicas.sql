-- Em Postgres, toda a função nova pode ser executada por PUBLIC (todos os
-- papéis, incluindo anon). Revogar só de anon não chega: é preciso revogar
-- de PUBLIC. Os dados já estavam protegidos pelas tabelas; isto fecha também
-- a execução das funções a pedidos sem sessão.
revoke execute on function public.report_sales(date, date, text)    from public;
revoke execute on function public.report_cashflow(date, date, text) from public;
grant  execute on function public.report_sales(date, date, text)    to authenticated;
grant  execute on function public.report_cashflow(date, date, text) to authenticated;
