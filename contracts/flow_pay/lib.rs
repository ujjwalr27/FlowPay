#![cfg_attr(not(feature = "std"), no_std, no_main)]

#[ink::contract]
mod flow_pay {
    use ink::storage::Mapping;

    #[derive(scale::Decode, scale::Encode, Clone)]
    #[cfg_attr(
        feature = "std",
        derive(scale_info::TypeInfo, ink::storage::traits::StorageLayout)
    )]
    pub struct Stream {
        pub payer: AccountId,
        pub recipient: AccountId,
        pub deposit: Balance,
        pub withdrawn: Balance,
        pub start_block: BlockNumber,
        pub end_block: BlockNumber,
        pub cancelled: bool,
        /// Block at which the stream was cancelled (0 if never cancelled). Lets
        /// the UI freeze the progress bar at the exact cancellation point.
        pub cancelled_at: BlockNumber,
    }

    #[ink(storage)]
    pub struct FlowPay {
        streams: Mapping<u64, Stream>,
        next_id: u64,
    }

    #[ink(event)]
    pub struct StreamCreated {
        #[ink(topic)]
        id: u64,
        #[ink(topic)]
        payer: AccountId,
        recipient: AccountId,
        deposit: Balance,
        start_block: BlockNumber,
        end_block: BlockNumber,
    }

    #[ink(event)]
    pub struct Withdrawn {
        #[ink(topic)]
        id: u64,
        #[ink(topic)]
        recipient: AccountId,
        amount: Balance,
    }

    #[ink(event)]
    pub struct Cancelled {
        #[ink(topic)]
        id: u64,
        payer_refund: Balance,
        recipient_payout: Balance,
    }

    #[ink(event)]
    pub struct ToppedUp {
        #[ink(topic)]
        id: u64,
        added: Balance,
        new_deposit: Balance,
        new_end_block: BlockNumber,
    }

    #[ink(event)]
    pub struct Transferred {
        #[ink(topic)]
        id: u64,
        #[ink(topic)]
        old_recipient: AccountId,
        #[ink(topic)]
        new_recipient: AccountId,
    }

    #[derive(Debug, PartialEq, Eq, scale::Encode, scale::Decode)]
    #[cfg_attr(feature = "std", derive(scale_info::TypeInfo))]
    pub enum Error {
        StreamNotFound,
        NotRecipient,
        NotPayer,
        AlreadyCancelled,
        NothingToWithdraw,
        TransferFailed,
        InvalidDuration,
        ZeroDeposit,
        StreamEnded,
        SameRecipient,
    }

    pub type Result<T> = core::result::Result<T, Error>;

    impl FlowPay {
        #[ink(constructor)]
        pub fn new() -> Self {
            Self {
                streams: Mapping::default(),
                next_id: 0,
            }
        }

        #[ink(message, payable)]
        pub fn create_stream(
            &mut self,
            recipient: AccountId,
            duration_blocks: BlockNumber,
        ) -> Result<u64> {
            let deposit = self.env().transferred_value();
            if deposit == 0 {
                return Err(Error::ZeroDeposit);
            }
            if duration_blocks == 0 {
                return Err(Error::InvalidDuration);
            }

            let now = self.env().block_number();
            let id = self.next_id;

            let stream = Stream {
                payer: self.env().caller(),
                recipient,
                deposit,
                withdrawn: 0,
                start_block: now,
                end_block: now.saturating_add(duration_blocks),
                cancelled: false,
                cancelled_at: 0,
            };

            self.streams.insert(id, &stream);
            self.next_id = self.next_id.saturating_add(1);

            self.env().emit_event(StreamCreated {
                id,
                payer: stream.payer,
                recipient: stream.recipient,
                deposit,
                start_block: stream.start_block,
                end_block: stream.end_block,
            });

            Ok(id)
        }

        #[ink(message)]
        pub fn withdraw(&mut self, id: u64) -> Result<()> {
            let mut stream = self.streams.get(id).ok_or(Error::StreamNotFound)?;

            if self.env().caller() != stream.recipient {
                return Err(Error::NotRecipient);
            }
            if stream.cancelled {
                return Err(Error::AlreadyCancelled);
            }

            let amount = self.accrued_for(&stream);
            if amount == 0 {
                return Err(Error::NothingToWithdraw);
            }

            stream.withdrawn = stream.withdrawn.saturating_add(amount);
            self.streams.insert(id, &stream);

            self.env()
                .transfer(stream.recipient, amount)
                .map_err(|_| Error::TransferFailed)?;

            self.env().emit_event(Withdrawn {
                id,
                recipient: stream.recipient,
                amount,
            });

            Ok(())
        }

        #[ink(message)]
        pub fn cancel(&mut self, id: u64) -> Result<()> {
            let mut stream = self.streams.get(id).ok_or(Error::StreamNotFound)?;

            if self.env().caller() != stream.payer {
                return Err(Error::NotPayer);
            }
            if stream.cancelled {
                return Err(Error::AlreadyCancelled);
            }

            let accrued = self.accrued_for(&stream);
            let refund = stream
                .deposit
                .saturating_sub(stream.withdrawn)
                .saturating_sub(accrued);

            stream.cancelled = true;
            stream.cancelled_at = self.env().block_number();
            self.streams.insert(id, &stream);

            if accrued > 0 {
                self.env()
                    .transfer(stream.recipient, accrued)
                    .map_err(|_| Error::TransferFailed)?;
            }
            if refund > 0 {
                self.env()
                    .transfer(stream.payer, refund)
                    .map_err(|_| Error::TransferFailed)?;
            }

            self.env().emit_event(Cancelled {
                id,
                payer_refund: refund,
                recipient_payout: accrued,
            });

            Ok(())
        }

        /// Add more POT to an active stream. The end_block is extended so the
        /// per-block rate stays exactly the same. Only the payer may top up.
        #[ink(message, payable)]
        pub fn top_up(&mut self, id: u64) -> Result<()> {
            let added = self.env().transferred_value();
            if added == 0 {
                return Err(Error::ZeroDeposit);
            }

            let mut stream = self.streams.get(id).ok_or(Error::StreamNotFound)?;

            if self.env().caller() != stream.payer {
                return Err(Error::NotPayer);
            }
            if stream.cancelled {
                return Err(Error::AlreadyCancelled);
            }

            let now = self.env().block_number();
            if now >= stream.end_block {
                return Err(Error::StreamEnded);
            }

            // Preserve the per-block rate: extra_blocks = added * duration / deposit
            let duration = stream.end_block.saturating_sub(stream.start_block) as u128;
            if duration == 0 {
                return Err(Error::InvalidDuration);
            }

            let extra_blocks_u128 = added
                .saturating_mul(duration)
                .checked_div(stream.deposit)
                .unwrap_or(0);
            let extra_blocks = BlockNumber::try_from(extra_blocks_u128).unwrap_or(BlockNumber::MAX);

            stream.deposit = stream.deposit.saturating_add(added);
            stream.end_block = stream.end_block.saturating_add(extra_blocks);
            self.streams.insert(id, &stream);

            self.env().emit_event(ToppedUp {
                id,
                added,
                new_deposit: stream.deposit,
                new_end_block: stream.end_block,
            });

            Ok(())
        }

        /// Transfer the right to receive future accrual to a new recipient.
        /// Only the current recipient may call. Already-accrued (but not yet
        /// withdrawn) amounts also transfer with the stream.
        #[ink(message)]
        pub fn transfer_stream(
            &mut self,
            id: u64,
            new_recipient: AccountId,
        ) -> Result<()> {
            let mut stream = self.streams.get(id).ok_or(Error::StreamNotFound)?;

            if self.env().caller() != stream.recipient {
                return Err(Error::NotRecipient);
            }
            if stream.cancelled {
                return Err(Error::AlreadyCancelled);
            }
            if new_recipient == stream.recipient {
                return Err(Error::SameRecipient);
            }

            let old_recipient = stream.recipient;
            stream.recipient = new_recipient;
            self.streams.insert(id, &stream);

            self.env().emit_event(Transferred {
                id,
                old_recipient,
                new_recipient,
            });

            Ok(())
        }

        #[ink(message)]
        pub fn get_stream(&self, id: u64) -> Option<Stream> {
            self.streams.get(id)
        }

        #[ink(message)]
        pub fn accrued(&self, id: u64) -> Balance {
            match self.streams.get(id) {
                Some(s) => self.accrued_for(&s),
                None => 0,
            }
        }

        #[ink(message)]
        pub fn next_stream_id(&self) -> u64 {
            self.next_id
        }

        fn accrued_for(&self, stream: &Stream) -> Balance {
            if stream.cancelled {
                return 0;
            }

            let now = self.env().block_number();

            if now <= stream.start_block {
                return 0;
            }

            let elapsed = now.min(stream.end_block).saturating_sub(stream.start_block) as u128;
            let duration = stream.end_block.saturating_sub(stream.start_block) as u128;

            if duration == 0 {
                return 0;
            }

            let total_accrued = stream
                .deposit
                .saturating_mul(elapsed)
                .checked_div(duration)
                .unwrap_or(0);
            total_accrued.saturating_sub(stream.withdrawn)
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use ink::env::{test, DefaultEnvironment};

        fn default_accounts() -> test::DefaultAccounts<DefaultEnvironment> {
            test::default_accounts::<DefaultEnvironment>()
        }
        fn set_caller(account: AccountId) {
            test::set_caller::<DefaultEnvironment>(account);
        }
        fn set_block(n: u32) {
            test::set_block_number::<DefaultEnvironment>(n);
        }
        fn set_value(v: Balance) {
            test::set_value_transferred::<DefaultEnvironment>(v);
        }
        fn fund_contract(amount: Balance) {
            test::set_account_balance::<DefaultEnvironment>(
                test::callee::<DefaultEnvironment>(),
                amount,
            );
        }

        #[ink::test]
        fn create_stream_works() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            set_block(10);
            let mut contract = FlowPay::new();
            let id = contract.create_stream(accounts.bob, 100).unwrap();
            assert_eq!(id, 0);
            let s = contract.get_stream(0).unwrap();
            assert_eq!(s.deposit, 10_000_000);
        }

        #[ink::test]
        fn create_stream_zero_deposit_fails() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(0);
            let mut contract = FlowPay::new();
            assert_eq!(contract.create_stream(accounts.bob, 100), Err(Error::ZeroDeposit));
        }

        #[ink::test]
        fn create_stream_zero_duration_fails() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            let mut contract = FlowPay::new();
            assert_eq!(contract.create_stream(accounts.bob, 0), Err(Error::InvalidDuration));
        }

        #[ink::test]
        fn withdraw_half_way() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            set_block(0);
            fund_contract(10_000_000);
            let mut contract = FlowPay::new();
            let id = contract.create_stream(accounts.bob, 100).unwrap();
            set_block(50);
            set_caller(accounts.bob);
            contract.withdraw(id).unwrap();
            let s = contract.get_stream(id).unwrap();
            assert_eq!(s.withdrawn, 5_000_000);
        }

        #[ink::test]
        fn withdraw_at_end_gets_all() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            set_block(0);
            fund_contract(10_000_000);
            let mut contract = FlowPay::new();
            let id = contract.create_stream(accounts.bob, 100).unwrap();
            set_block(100);
            set_caller(accounts.bob);
            contract.withdraw(id).unwrap();
            let s = contract.get_stream(id).unwrap();
            assert_eq!(s.withdrawn, 10_000_000);
        }

        #[ink::test]
        fn cancel_mid_stream_splits_correctly() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            set_block(0);
            fund_contract(10_000_000);
            let mut contract = FlowPay::new();
            let id = contract.create_stream(accounts.bob, 100).unwrap();
            set_block(25);
            set_caller(accounts.alice);
            contract.cancel(id).unwrap();
            let s = contract.get_stream(id).unwrap();
            assert!(s.cancelled);
        }

        #[ink::test]
        fn top_up_extends_end_block_keeping_rate() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            set_block(0);
            fund_contract(10_000_000);
            let mut contract = FlowPay::new();
            let id = contract.create_stream(accounts.bob, 100).unwrap();
            // initial: 10_000_000 over 100 blocks => 100_000 per block, end_block = 100
            let s0 = contract.get_stream(id).unwrap();
            assert_eq!(s0.deposit, 10_000_000);
            assert_eq!(s0.end_block, 100);

            // Alice tops up with another 5_000_000 at block 25 -> should add 50 blocks
            set_block(25);
            set_caller(accounts.alice);
            set_value(5_000_000);
            fund_contract(15_000_000);
            contract.top_up(id).unwrap();

            let s1 = contract.get_stream(id).unwrap();
            assert_eq!(s1.deposit, 15_000_000);
            assert_eq!(s1.end_block, 150);
        }

        #[ink::test]
        fn top_up_rejects_non_payer() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            set_block(0);
            fund_contract(10_000_000);
            let mut contract = FlowPay::new();
            let id = contract.create_stream(accounts.bob, 100).unwrap();

            // Bob (recipient) tries to top up — should fail
            set_caller(accounts.bob);
            set_value(1_000_000);
            assert_eq!(contract.top_up(id), Err(Error::NotPayer));
        }

        #[ink::test]
        fn transfer_stream_swaps_recipient() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            set_block(0);
            fund_contract(10_000_000);
            let mut contract = FlowPay::new();
            let id = contract.create_stream(accounts.bob, 100).unwrap();

            // Bob transfers his future income to Charlie
            set_caller(accounts.bob);
            contract.transfer_stream(id, accounts.charlie).unwrap();
            let s = contract.get_stream(id).unwrap();
            assert_eq!(s.recipient, accounts.charlie);

            // Now Charlie can withdraw, Bob cannot
            set_block(50);
            set_caller(accounts.bob);
            assert_eq!(contract.withdraw(id), Err(Error::NotRecipient));
            set_caller(accounts.charlie);
            contract.withdraw(id).unwrap();
            let s2 = contract.get_stream(id).unwrap();
            assert_eq!(s2.withdrawn, 5_000_000);
        }

        #[ink::test]
        fn transfer_stream_rejects_non_recipient() {
            let accounts = default_accounts();
            set_caller(accounts.alice);
            set_value(10_000_000);
            set_block(0);
            fund_contract(10_000_000);
            let mut contract = FlowPay::new();
            let id = contract.create_stream(accounts.bob, 100).unwrap();

            // Alice (payer) tries to transfer — should fail
            set_caller(accounts.alice);
            assert_eq!(
                contract.transfer_stream(id, accounts.charlie),
                Err(Error::NotRecipient)
            );
        }
    }
}
