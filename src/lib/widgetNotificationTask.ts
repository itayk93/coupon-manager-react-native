import {Platform} from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import {isWidgetSupported} from '../../modules/coupon-widget';
import {refreshWidget} from './widgetBackgroundTask';
const NAME='coupon-widget-notification-refresh';
if(Platform.OS!=='web'&&!TaskManager.isTaskDefined(NAME))TaskManager.defineTask(NAME,async({error})=>{
 if(!error&&isWidgetSupported)await refreshWidget();
});
export async function registerWidgetNotificationTask(){
 if(!isWidgetSupported)return;
 if(!(await TaskManager.isTaskRegisteredAsync(NAME)))await Notifications.registerTaskAsync(NAME);
}
