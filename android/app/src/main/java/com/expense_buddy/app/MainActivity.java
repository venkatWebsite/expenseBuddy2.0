package com.expense_buddy.app;

import android.os.Bundle;
import com.expense_buddy.app.upi.UpiTrackerPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpiTrackerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
